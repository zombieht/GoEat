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

function insertMeal() {
  db.insert(meals)
    .values({
      id: 'm',
      createdBy: user.id,
      date: '2030-01-01',
      mealType: 'lunch',
      diningTime: nowSec() + 3600,
      orderDeadline: nowSec() + 600,
    })
    .run()
}

test('网页认领和取消掌勺，已取消或完成的饭局禁止变更掌勺人', async () => {
  const { toggleCook } = await import('../lib/actions/meals')
  insertMeal()
  for (const expected of [user.id, null]) {
    assert.deepEqual(await toggleCook('m'), { ok: true })
    assert.equal(db.select().from(meals).get()?.cookId, expected)
  }
  for (const status of ['cancelled', 'done'] as const) {
    db.update(meals).set({ status }).run()
    assert.deepEqual(await toggleCook('m'), {
      ok: false,
      error: 'err.mealNotEditable',
    })
    assert.equal(db.select().from(meals).get()?.cookId, null)
  }
})

test('取消后仅开饭前可恢复，过截止补开，已完成不可回退', async () => {
  const { updateMealFor } = await import('../lib/services/meals')
  insertMeal()
  const set = (status: typeof meals.$inferSelect.status) =>
    updateMealFor(user, 'm', { status })
  assert.ok(set('cancelled').ok)
  assert.deepEqual(set('done'), { ok: false, code: 'mealNotEditable' })
  assert.ok(set('cooking').ok)
  assert.ok(set('cancelled').ok)
  db.update(meals)
    .set({ orderDeadline: nowSec() - 1, deadlineReminded: true })
    .run()
  const reopened = set('ordering')
  assert.ok(reopened.ok && reopened.value.orderDeadline > nowSec())
  assert.equal(reopened.value.deadlineReminded, false)
  assert.ok(set('cancelled').ok)
  db.update(meals).set({ diningTime: nowSec() }).run()
  for (const status of ['ordering', 'cooking'] as const) {
    assert.deepEqual(set(status), { ok: false, code: 'cannotReopen' })
  }
  assert.equal(db.select().from(meals).get()?.status, 'cancelled')
  db.update(meals).set({ status: 'ordering' }).run()
  assert.ok(set('done').ok)
  for (const status of ['ordering', 'cooking', 'cancelled'] as const) {
    assert.deepEqual(set(status), { ok: false, code: 'mealNotEditable' })
  }
})

test('批量点菜跳过下架菜和重复项，删除已点菜只下架，截止后拒绝点菜', async () => {
  const { addOrdersFor } = await import('../lib/services/meals')
  const { deleteDishFor } = await import('../lib/services/dishes')
  insertMeal()
  db.insert(dishes)
    .values([
      { id: 'a', name: '蛋', createdBy: user.id },
      { id: 'b', name: '饭', createdBy: user.id, status: 'archived' },
    ])
    .run()
  const add = () => addOrdersFor(user, 'm', ['a', 'a', 'b'])
  assert.deepEqual(add(), { ok: true, value: { added: 1 } })
  assert.deepEqual(add(), { ok: true, value: { added: 0 } })
  assert.deepEqual(await deleteDishFor(user, 'a'), {
    ok: true,
    value: { archived: true },
  })
  assert.deepEqual(await deleteDishFor(user, 'b'), {
    ok: true,
    value: { archived: false },
  })
  assert.equal(db.select().from(orders).get()?.dishId, 'a')
  db.update(meals).set({ orderDeadline: nowSec() }).run()
  assert.deepEqual(add(), { ok: false, code: 'orderClosed' })
})

test('表单和 API 标签都先截断再去重，保留前六个', async () => {
  const { createDish } = await import('../lib/actions/dishes')
  const { normalizeDishFields } = await import('../lib/services/dishes')
  const long = '甲'.repeat(20)
  const tags = [long + '乙', long, '二', '三', '四', '五', '六', '七']
  const form = new FormData()
  form.set('name', '面')
  form.set('tags', tags.join('，'))
  assert.ok((await createDish(form)).ok)
  const expected = [long, '二', '三', '四', '五', '六']
  assert.deepEqual(db.select().from(dishes).get()?.tags, expected)
  assert.deepEqual(normalizeDishFields({ tags }, true), {
    ok: true,
    value: { tags: expected },
  })
})

test('快速重复评价只更新一条记录', async () => {
  const { submitReview } = await import('../lib/actions/reviews')
  insertMeal()
  db.update(meals).set({ status: 'done' }).run()
  const results = await Promise.all(
    [3, 5].map((rating) => submitReview('m', { rating })),
  )
  assert.ok(results.every((result) => result.ok))
  assert.deepEqual(db.$client.prepare('SELECT rating FROM reviews').all(), [
    { rating: 5 },
  ])
})
