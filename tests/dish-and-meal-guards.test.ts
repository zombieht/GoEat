import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before, beforeEach } from 'node:test'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { zipSync } from 'fflate'
import sharp from 'sharp'
import {
  dishes,
  dishCoverJobs,
  meals,
  orders,
  users,
  type User,
} from '../lib/db/schema'
import { syncCoverJob } from '../lib/services/cover-queue'
import { nowSec } from '../lib/time'

// 在独立的测试进程内替代 Next 请求上下文和外部网络，保留真实 SQLite、图片处理和队列。
const dir = mkdtempSync(join(tmpdir(), 'goeat-guards-'))
process.env.DATA_DIR = dir
const stubs = new Set([
  '@/lib/auth/user',
  '@/lib/i18n/server',
  '@/lib/recipe/fetch',
  '@/lib/llm/cover',
  'next/cache',
])
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'server-only')
      return next('next/dist/compiled/server-only/empty.js', context)
    if (stubs.has(specifier))
      return { shortCircuit: true, url: import.meta.url }
    return next(specifier, context)
  },
})

let db: typeof import('../lib/db/client').db
let user: User
let photo: Buffer
let cover: PromiseWithResolvers<Buffer>
export const getCurrentUser = async () => user
export const getT = async () => (key: string) => key
const refreshedPaths: string[] = []
export function revalidatePath(path: string) {
  refreshedPaths.push(path)
}
export const safeFetchResource = async () => ({ body: photo })
export const generateCover = () => cover.promise

before(async () => {
  db = (await import('../lib/db/client')).db
  migrate(db, { migrationsFolder: 'drizzle' })
  user = db
    .insert(users)
    .values({ name: '测试', passwordHash: '-' })
    .returning()
    .get()
  photo = await sharp({
    create: { width: 10, height: 10, channels: 3, background: '#abc' },
  })
    .png()
    .toBuffer()
})

beforeEach(() => {
  cover = Promise.withResolvers<Buffer>()
  db.$client.exec('DELETE FROM dishes; DELETE FROM settings; DELETE FROM meals')
})

after(() => {
  hooks.deregister()
  db?.$client.close()
  rmSync(dir, { recursive: true, force: true })
})

function enableCovers() {
  db.$client.exec(
    "INSERT INTO settings(key,value) VALUES ('llm.image.enabled','1'),('llm.image.model','test')",
  )
}

test('空队列和禁用模型时不轮询，提前唤醒会替换原定时器', async (t) => {
  const { wakeCoverWorker, startCoverWorker } = await import(
    '../lib/services/dish-cover'
  )
  const timeout = t.mock.method(globalThis, 'setTimeout')
  const interval = t.mock.method(globalThis, 'setInterval')
  t.mock.method(Date, 'now', () => 100_000)
  db.insert(dishes).values({ id: 'a', name: '萝卜' }).run()
  syncCoverJob(db, 'a', true, 150)
  startCoverWorker()
  assert.equal(timeout.mock.callCount(), 0)
  enableCovers()
  wakeCoverWorker()
  assert.equal(timeout.mock.callCount(), 1)
  const first = timeout.mock.calls[0]
  assert.equal(first.arguments[1], 50_000)
  assert.equal(first.result?.hasRef(), false)
  db.insert(dishes).values({ id: 'b', name: '鸡蛋' }).run()
  syncCoverJob(db, 'b', true, 105)
  const clear = t.mock.method(globalThis, 'clearTimeout')
  wakeCoverWorker()
  assert.equal(clear.mock.calls[0].arguments[0], first.result)
  assert.equal(timeout.mock.calls[1].arguments[1], 5000)
  db.delete(dishes).run()
  wakeCoverWorker()
  assert.equal(clear.mock.calls[1].arguments[0], timeout.mock.calls[1].result)
  assert.equal(timeout.mock.callCount(), 2)
  assert.equal(interval.mock.callCount(), 0)
})

test('API 建菜唤醒队列，上传图片取消旧任务，清图后重新生成', async (t) => {
  const { createDishFor, updateDishFor } = await import(
    '../lib/services/dishes'
  )
  enableCovers()
  const created = await createDishFor(user, { name: '豆腐' })
  assert.ok(created.ok)
  const { id } = created.value
  const job = () => db.select().from(dishCoverJobs).get()
  assert.equal(job()?.status, 'running')
  const uploaded = await updateDishFor(user, id, {
    imageUrl: 'https://example.org/photo.png',
  })
  assert.ok(uploaded.ok && uploaded.value.imagePath)
  assert.equal(job(), undefined)

  // 旧请求尚未完成，新任务应等待它退出，且不能被旧结果覆盖。
  const cleared = await updateDishFor(user, id, { imageUrl: null })
  assert.ok(cleared.ok)
  assert.equal(cleared.value.imagePath, null)
  assert.equal(job()?.status, 'pending')
  const old = cover
  cover = Promise.withResolvers<Buffer>()
  old.resolve(photo)
  await t.waitFor(() => assert.equal(job()?.status, 'running'))
  assert.equal(db.select().from(dishes).get()?.imagePath, null)
  cover.resolve(photo)
  await t.waitFor(() => assert.equal(job(), undefined))
  assert.ok(db.select().from(dishes).get()?.imagePath)
})

test('API 仅下架不触发生图，修改无图菜谱会提交任务', async (t) => {
  const { updateDishFor } = await import('../lib/services/dishes')
  db.insert(dishes).values({ id: 'a', name: '炒饭', createdBy: user.id }).run()
  enableCovers()
  assert.ok((await updateDishFor(user, 'a', { status: 'archived' })).ok)
  assert.ok((await updateDishFor(user, 'a', { status: 'active' })).ok)
  assert.equal(db.select().from(dishCoverJobs).get(), undefined)
  assert.ok((await updateDishFor(user, 'a', { instructions: '大火翻炒' })).ok)
  assert.equal(db.select().from(dishCoverJobs).get()?.status, 'running')
  cover.resolve(photo)
  await t.waitFor(() => assert.ok(db.select().from(dishes).get()?.imagePath))
})

test('菜单补图会取消等待重试的生图任务', async () => {
  const { importMenu } = await import('../lib/menu-transfer')
  db.insert(dishes).values({ id: 'a', name: '炒饭' }).run()
  syncCoverJob(db, 'a', true, nowSec() + 30)
  const zip = zipSync({ '炒饭.png': photo })
  const file = new File([new Uint8Array(zip)], '菜单.zip')
  const result = await importMenu(file, user.id)
  assert.equal(result.imagesAdded, 1)
  assert.ok(db.select().from(dishes).get()?.imagePath)
  assert.equal(db.select().from(dishCoverJobs).get(), undefined)
})

test('含 2000 道菜的整库导出可重新导入，超过上限的清单被拒绝', async () => {
  const { buildMenuExport, importMenu } = await import('../lib/menu-transfer')
  db.$client.exec(`
    WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<2000)
    INSERT INTO dishes(id,name) SELECT n,'菜品'||n FROM seq
  `)
  const zip = await new Response(buildMenuExport()).blob()
  db.delete(dishes).run()
  const result = await importMenu(new File([zip], '菜单.zip'), user.id)
  assert.equal(result.created, 2000)
  assert.equal(db.select().from(dishes).all().length, 2000)
  const extra = JSON.stringify({ dishes: Array(2001).fill({ name: '超限' }) })
  await assert.rejects(
    importMenu(new File([extra], '菜单.json'), user.id),
    /BAD_FILE/,
  )
})

test('截止时间可以等于开饭时间，但不能更晚', async () => {
  const { createMealFor } = await import('../lib/services/meals')
  const meal = {
    mealType: 'lunch' as const,
    date: '2027-01-10',
    diningTime: '12:00',
  }
  assert.deepEqual(createMealFor(user, { ...meal, deadline: '12:01' }), {
    ok: false,
    code: 'timeFmt',
  })
  assert.equal(db.select().from(meals).get(), undefined)
  assert.ok(createMealFor(user, { ...meal, deadline: '12:00' }).ok)
})

test('表单清除旧封面会删除文件，新上传的图片优先', async () => {
  const { updateDish } = await import('../lib/actions/dishes')
  const { saveImage } = await import('../lib/images')
  const { access } = await import('node:fs/promises')
  const imagePath = await saveImage(photo, 'dishes')
  db.insert(dishes)
    .values({ id: 'a', name: '炒饭', createdBy: user.id, imagePath })
    .run()
  const form = new FormData()
  form.set('name', '炒饭')
  form.set('clearImage', '1')
  form.set(
    'image',
    new File([new Uint8Array(photo)], '新图.png', { type: 'image/png' }),
  )
  assert.ok((await updateDish('a', form)).ok)
  const replacement = db.select().from(dishes).get()?.imagePath
  assert.ok(replacement && replacement !== imagePath)
  await assert.rejects(access(join(dir, 'uploads', imagePath)), {
    code: 'ENOENT',
  })
  form.delete('image')
  assert.ok((await updateDish('a', form)).ok)
  assert.equal(db.select().from(dishes).get()?.imagePath, null)
  await assert.rejects(access(join(dir, 'uploads', replacement)), {
    code: 'ENOENT',
  })
})

test('删除已点菜品返回成功并保留菜品及历史订单', async () => {
  const { deleteDish } = await import('../lib/actions/dishes')
  db.insert(dishes).values({ id: 'a', name: '鸡蛋', createdBy: user.id }).run()
  db.insert(meals)
    .values({
      id: 'm',
      mealType: 'lunch',
      date: '2026-01-01',
      diningTime: 100,
      orderDeadline: 90,
    })
    .run()
  db.insert(orders).values({ dishId: 'a', mealId: 'm', userId: user.id }).run()
  assert.deepEqual(await deleteDish('a'), { ok: true })
  assert.equal(db.select().from(dishes).get()?.status, 'archived')
  assert.equal(db.select().from(orders).get()?.dishId, 'a')
})

test('服务端拒绝未知菜品和饭局状态', async () => {
  const { setDishStatus } = await import('../lib/actions/dishes')
  const { setMealStatus } = await import('../lib/actions/meals')
  const invalid = 'invalid' as never
  const error = { ok: false, error: 'err.saveFailed' }
  assert.deepEqual(await setDishStatus('a', invalid), error)
  assert.deepEqual(await setMealStatus('m', invalid), error)
})

test('SSE 按用户和进程限流，取消和断开只释放一次名额', async (t) => {
  const { GET } = await import('../app/api/sync/route')
  const url = 'http://localhost/api/sync?view=dishes'
  const requests: AbortController[] = []
  const original = user
  t.after(() => {
    for (const request of requests) request.abort()
    user = original
  })
  const connect = () => {
    const controller = new AbortController()
    requests.push(controller)
    return GET(
      new Request(url, {
        headers: { Accept: 'text/event-stream' },
        signal: controller.signal,
      }),
    )
  }
  const first = await connect()
  for (let i = 1; i < 12; i++) assert.equal((await connect()).status, 200)
  assert.equal((await connect()).status, 429)
  assert.equal((await GET(new Request(url))).status, 200)
  await first.body!.cancel()
  requests[0].abort()
  assert.equal((await connect()).status, 200)
  assert.equal((await connect()).status, 429)
  for (let i = 12; i < 200; i++) {
    user = { ...original, id: String(i) }
    assert.equal((await connect()).status, 200)
  }
  assert.equal((await connect()).status, 429)
  requests[1].abort()
  assert.equal((await connect()).status, 200)
})

test('点菜备注按成员保留，截止、取消、超长和修改他人订单均被拒绝', async () => {
  const { updateOrderNote } = await import('../lib/services/meals')
  const { getOrderSnapshot } = await import('../lib/meals')
  const { mealContext } = await import('../lib/notify/dispatch')
  const { saveOrderNote } = await import('../lib/actions/meals')
  db.insert(meals).values({
    id: 'notes', date: '2030-01-01', mealType: 'lunch',
    diningTime: nowSec() + 3600, orderDeadline: nowSec() + 600,
  }).run()
  db.insert(dishes).values({ id: 'fish', name: '鱼' }).run()
  db.insert(users).values({ id: 'second', name: '家人', passwordHash: '-' }).run()
  const order = { mealId: 'notes', dishId: 'fish' }
  db.insert(orders).values({ ...order, userId: 'second', note: '少油' }).run()
  refreshedPaths.length = 0
  const save = (note: string) => saveOrderNote('notes', 'fish', note)
  assert.equal(await save('少辣'), false)
  db.insert(orders).values({ ...order, userId: user.id }).run()
  assert.equal(await save('  少辣  '), true)
  assert.equal(await save('辣'.repeat(51)), false)
  assert.deepEqual(refreshedPaths, ['/meals/notes'])
  const { buildMessage } = await import('../lib/notify/format')
  const context = mealContext('notes', true)
  assert.ok(context)
  assert.match(buildMessage('cooking', context).text, /测试：少辣/)
  assert.deepEqual(new Set(context.dishes[0].labels),
    new Set(['测试：少辣', '家人：少油']))
  assert.ok(getOrderSnapshot('notes')?.orders.some((o) => o.note === '少辣'))
  assert.equal(await save('  '), true)
  assert.equal(getOrderSnapshot('notes')?.orders.find((o) => o.userId === user.id)?.note, null)
  db.update(meals).set({ orderDeadline: nowSec() }).run()
  assert.equal(await save('已截止'), false)
  db.update(meals).set({ status: 'cancelled', orderDeadline: nowSec() + 60 }).run()
  assert.equal(updateOrderNote(user.id, 'notes', 'fish', '取消'), false)
})
