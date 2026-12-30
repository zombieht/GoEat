import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before, beforeEach } from 'node:test'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import sharp from 'sharp'
import { pantryItems, users } from '../lib/db/schema'
import { inferPantryLocation, parseQuickPantryInput } from '../lib/pantry-quick'
import { parsePantryVisionOutput } from '../lib/pantry-vision'

const today = '2026-01-31'
const parse = (text: string) => parseQuickPantryInput(text, today)
const vision = (text: string) => parsePantryVisionOutput(text, today)

test('拆分短项、连续数量和中英文标点，同时保留独立修饰词', () => {
  const items = parse(
    '葱 姜 蒜、五花肉 1 斤，牛奶 2 盒 7天;鸡蛋十个番茄4个；虾半斤\n两把菠菜,八角',
  )
  assert.deepEqual(
    items.map((i) => [i.name, i.quantity, i.unit]),
    [
      ['葱', null, null],
      ['姜', null, null],
      ['蒜', null, null],
      ['五花肉', 1, '斤'],
      ['牛奶', 2, '盒'],
      ['鸡蛋', 10, '个'],
      ['番茄', 4, '个'],
      ['虾', 0.5, '斤'],
      ['菠菜', 2, '把'],
      ['八角', null, null],
    ],
  )
  assert.equal(items[4].expiresOn, '2026-02-07')
  assert.deepEqual(
    parse('鸡蛋九十九个,苹果十二个,橙子二十个').map((i) => i.quantity),
    [99, 12, 20],
  )
})

test('前置英文数量、复数单位、大小写和跨单位去重', () => {
  const items = parse(
    '4 tomatoes 2 boxes milk, Milk 1 box, 0.5kg beef freezer, BEEF 250g, olive oil 1L',
  )
  assert.deepEqual(
    items.map((i) => [i.name, i.quantity, i.unit]),
    [
      ['tomatoes', 4, null],
      ['milk', 3, 'box'],
      ['beef', 0.75, 'kg'],
      ['olive oil', 1, 'l'],
    ],
  )
})

test('推断分区、显式覆盖和相对或绝对日期', () => {
  assert.deepEqual(
    ['排骨', '速冻水饺', '香菇', '燕麦', '青菜'].map(inferPantryLocation),
    ['freezer', 'freezer', 'pantry', 'pantry', 'fridge'],
  )
  const items = parse(
    '牛肉 500g 冷冻, 鱼 冷藏3天,苹果常温 2周, 面粉 fridge 1个月,葱 freezer 3d, 姜 pantry 2w, 鸡翅 2026-03-01',
  )
  assert.deepEqual(
    items.map((i) => [i.location, i.expiresOn]),
    [
      ['freezer', null],
      ['fridge', '2026-02-03'],
      ['pantry', '2026-02-14'],
      ['fridge', '2026-02-28'],
      ['freezer', '2026-02-03'],
      ['pantry', '2026-02-14'],
      ['freezer', '2026-03-01'],
    ],
  )
  assert.deepEqual(
    parse('冷藏,3天, 2盒, 鸡蛋100000个,鱼 2026-02-30, 苹果-3个, ???'),
    [],
  )
  assert.equal(
    parse(
      Array.from(
        { length: 40 },
        (_, i) => '菜' + String.fromCharCode(0x4e60 + i),
      ).join(','),
    ).length,
    30,
  )
})

test('视觉结果支持数组、对象、代码块，排除小票噪音和非法项', () => {
  const rows = [
    { name: ' 鱼 ', quantity: '2', unit: ' 条 ', shelfLifeDays: 3 },
    { name: '苹果', location: 'pantry', expiresOn: '2026-03-01' },
    ...['塑料袋', '配送费', '满减优惠', '合计金额', 'Subtotal', '12.30'].map(
      (name) => ({ name }),
    ),
    null,
    { name: {} },
    { name: '鸡蛋', quantity: -1 },
  ]
  const expected = parse('鱼2条 3天, 苹果常温 2026-03-01')
  assert.deepEqual(vision(JSON.stringify(rows)), expected)
  assert.deepEqual(
    vision(
      '<think>{}</think>\n```json\n' +
        JSON.stringify({ items: rows }) +
        '\n```',
    ),
    expected,
  )
  for (const raw of ['', 'no JSON', '[{"name":', '{"items":42}', '{}'])
    assert.deepEqual(vision(raw), [])
  assert.equal(
    vision(JSON.stringify(Array(35).fill({ name: '葱' }))).length,
    30,
  )
})

// 仅替换请求上下文和远程模型，使用真实迁移、SQLite 和图片编解码。
const dir = mkdtempSync(join(tmpdir(), 'goeat-pantry-'))
process.env.DATA_DIR = dir
const stubs = new Set([
  'next/cache',
  '@/lib/auth/user',
  '@/lib/i18n/server',
  '@/lib/llm/client',
  '@/lib/llm/settings',
  '@/lib/settings',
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
let service: typeof import('../lib/services/pantry')
let actions: typeof import('../lib/actions/pantry')
let userId: string
let response: PromiseWithResolvers<string>
let contacted: PromiseWithResolvers<void>
export const getCurrentUser = async () => ({ id: userId })
export const getT = async () => (key: string) => key
export const getLocale = async () => 'zh'
export const getSettings = () => ({ timezone: 'Asia/Shanghai' })
export const getStoredLlmConfig = () => ({ enabled: true, visionEnabled: true })
export const revalidatePath = () => undefined
export function chatJson(_: unknown, options: { images: string[] }) {
  contacted.resolve()
  assert.match(options.images[0], /^data:image\/jpeg;base64,/)
  return response.promise
}

before(async () => {
  db = (await import('../lib/db/client')).db
  migrate(db, { migrationsFolder: 'drizzle' })
  userId = db
    .insert(users)
    .values({ name: '测试', passwordHash: '-' })
    .returning()
    .get().id
  service = await import('../lib/services/pantry')
  actions = await import('../lib/actions/pantry')
})
beforeEach(() => {
  db.delete(pantryItems).run()
})
after(() => {
  hooks.deregister()
  db?.$client.close()
  rmSync(dir, { recursive: true, force: true })
})

test('同名累加、单位换算、封顶、保留较晚日期与备注', () => {
  const add = (text: string) =>
    service.upsertPantryBatch(parse(text), userId, today)
  const result = add('鸡蛋6个,肉500克,Milk 1l 7天,葱,盐99999g')
  assert.equal(result.added, 5)
  service.updatePantryItem(result.items[1].id, { note: '里脊' })
  const updated = add('鸡蛋2个,肉半斤,milk 250ml 3天,葱2把,盐10g')
  assert.equal(updated.updated, 5)
  assert.equal(updated.added, 0)
  assert.deepEqual(
    updated.items.map((i) => i.quantity),
    [8, 750, 1.25, 2, 99999],
  )
  assert.equal(updated.items[1].note, '里脊')
  assert.equal(updated.items[2].expiresOn, '2026-02-07')
  const incompatible = add('鸡蛋1盒 10天').items[0]
  assert.equal(incompatible.quantity, 1)
  assert.equal(incompatible.expiresOn, '2026-02-10')
  assert.equal(incompatible.unit, '盒')
  assert.equal(service.getPantryItem(updated.items[0].id)?.quantity, 8)
  assert.equal(service.getPantryItem(updated.items[0].id)?.expiresOn, null)
  assert.equal(service.listPantry().length, 6)
})

test('新货独立于过期库存，到期当天仍可合并', () => {
  const add = (text: string) =>
    service.upsertPantryBatch(parse(text), userId, today)
  const old = add('番茄2个 2026-01-30').items[0]
  const fresh = add('番茄3个')
  assert.equal(fresh.added, 1)
  assert.notEqual(fresh.items[0].id, old.id)
  assert.equal(fresh.items[0].expiresOn, null)
  assert.equal(fresh.items[0].quantity, 3)
  assert.deepEqual(service.getPantryItem(old.id), old)
  add('牛奶1盒 2026-01-31')
  assert.equal(add('纯牛奶2盒').items[0].quantity, 3)
})

test('快录复活已用完的过期库存时清空旧日期', () => {
  const old = service.upsertPantryBatch(
    parse('牛奶0盒 2026-01-30'),
    userId,
    today,
  ).items[0]
  const revived = service.upsertPantryBatch(parse('纯牛奶2盒'), userId, today)
    .items[0]
  assert.equal(revived.id, old.id)
  assert.equal(revived.quantity, 2)
  assert.equal(revived.expiresOn, null)
})

test('快录按同义词累加，保留库存名称和大蒜单位', () => {
  const add = (text: string) =>
    service.upsertPantryBatch(parse(text), userId, today)
  add('番茄2个,纯牛奶1盒,蒜头1头,马铃薯2个')
  const result = add('西红柿2个,牛奶2盒,大蒜10瓣,土豆1个')
  assert.equal(result.added, 0)
  assert.equal(result.updated, 4)
  assert.deepEqual(
    result.items.map(({ name, quantity, unit }) => [name, quantity, unit]),
    [
      ['番茄', 4, '个'],
      ['纯牛奶', 3, '盒'],
      ['蒜头', 2, '头'],
      ['马铃薯', 3, '个'],
    ],
  )
})

test('同批快录优先合并有效库存，跳过过期项和零库存', () => {
  const add = (text: string) =>
    service.upsertPantryBatch(parse(text), userId, today)
  const empty = service.createPantryItem(parse('蒜头0头')[0], userId)
  const expired = service.createPantryItem(
    parse('大蒜1头 2026-01-30')[0],
    userId,
  )
  const active = service.createPantryItem(parse('大蒜5瓣')[0], userId)
  const result = add('蒜头1头,大蒜2瓣')
  assert.equal(result.updated, 1)
  assert.equal(result.items[0].id, active.id)
  assert.equal(result.items[0].quantity, 17)
  assert.equal(result.items[0].unit, '瓣')
  assert.deepEqual(service.getPantryItem(empty.id), empty)
  assert.deepEqual(service.getPantryItem(expired.id), expired)
})

test('用完后复活替换旧属性，补货只处理零库存并清理过期日', async () => {
  const { items } = service.upsertPantryBatch(
    parse('肉0斤 3天,油0瓶 2020-01-01,葱0'),
    userId,
  )
  const revived = service.upsertPantryBatch(parse('肉 冷藏'), userId).items[0]
  assert.equal(revived.id, items[0].id)
  assert.deepEqual(
    [revived.quantity, revived.unit, revived.expiresOn, revived.location],
    [null, null, null, 'fridge'],
  )
  await actions.restockPantryItem(items[1].id)
  await actions.restockPantryItem(items[2].id)
  assert.equal(service.getPantryItem(items[1].id)?.quantity, 1)
  assert.equal(service.getPantryItem(items[1].id)?.expiresOn, null)
  assert.equal(service.getPantryItem(items[2].id)?.quantity, null)
  await actions.markPantryUsedUp(revived.id)
  assert.deepEqual(await actions.quickAddPantry('肉2kg'), {
    ok: true,
    added: 0,
    updated: 1,
  })
  await actions.restockPantryItem(revived.id)
  assert.equal(service.getPantryItem(revived.id)?.quantity, 2)
})

test('批量写入中途失败时整批回滚', () => {
  const first = service.upsertPantryBatch(parse('苹果2个'), userId).items[0]
  assert.throws(
    () => service.upsertPantryBatch(parse('苹果3个,葱'), 'missing-user'),
    /FOREIGN KEY/,
  )
  assert.equal(service.getPantryItem(first.id)?.quantity, 2)
})

test('识图限制文件、阻止并发、确认前不写入', async () => {
  const form = new FormData()
  const recognize = () => actions.recognizePantryImages(form)
  assert.equal((await recognize()).ok, false)
  form.set('images', new Blob(['bad']), 'bad.jpg')
  assert.equal((await recognize()).ok, false)
  const png = await sharp({
    create: { width: 5, height: 5, channels: 3, background: '#abc' },
  })
    .png()
    .toBuffer()
  const photo = new Blob([new Uint8Array(png)])
  form.set(
    'images',
    new Blob([photo, new Uint8Array(5 * 1024 * 1024)]),
    'big.png',
  )
  assert.equal((await recognize()).ok, false)
  form.delete('images')
  for (let i = 0; i < 5; i++) form.append('images', photo, 'a.png')
  assert.equal((await recognize()).ok, false)
  form.set('images', photo, 'a.png')
  response = Promise.withResolvers<string>()
  contacted = Promise.withResolvers<void>()
  const pending = recognize()
  await contacted.promise
  assert.deepEqual(await recognize(), { ok: false, error: 'dishform.busy' })
  response.resolve('[{"name":"葱"}]')
  const result = await pending
  assert.ok(result.ok)
  assert.equal(service.listPantry().length, 0)
  assert.deepEqual(await actions.batchSavePantry(result.items), {
    ok: true,
    added: 1,
    updated: 0,
  })
  assert.equal(service.listPantry().length, 1)
})

test('默认分区推断不误将牛奶、牛油果、玉米或冰糖分到冷冻', () => {
  assert.equal(inferPantryLocation('牛奶'), 'fridge')
  assert.equal(inferPantryLocation('牛油果'), 'fridge')
  assert.equal(inferPantryLocation('玉米'), 'fridge')
  assert.equal(inferPantryLocation('冰糖'), 'pantry')
  assert.equal(inferPantryLocation('牛腩'), 'freezer')
  assert.equal(inferPantryLocation('五花肉'), 'freezer')
})

test('烘焙原料和调味精萃默认放常温', () => {
  for (const name of ['香草精', '酵母', '吉利丁', '抹茶粉', '孜然', '蜂蜜'])
    assert.equal(inferPantryLocation(name), 'pantry')
})

test('小数月和周按天取整，整数月按日历推算', () => {
  assert.deepEqual(
    parse('肉半个月,鱼1.5个月,虾半周,奶1个月').map((i) => i.expiresOn),
    ['2026-02-15', '2026-03-17', '2026-02-04', '2026-02-28'],
  )
})

test('快录分开不兼容的同名批次，识图追加到兼容库存并保留小数', () => {
  const items = parse(
    '西红柿2个,西红柿500克,番茄1枚,红薯1公斤,地瓜4克,牛肉1两,牛肉1lb',
  )
  assert.deepEqual(
    items.map((i) => [i.quantity, i.unit]),
    [
      [3, '个'],
      [500, '克'],
      [1.004, '公斤'],
      [10.07184, '两'],
    ],
  )
  service.upsertPantryBatch(items, userId, today)
  const result = service.upsertPantryBatch(
    vision(
      JSON.stringify([
        { name: '西红柿', quantity: 2, unit: '盒' },
        { name: '番茄', quantity: 0.004, unit: 'kg' },
        { name: '番薯', quantity: 4, unit: 'g' },
      ]),
    ),
    userId,
    today,
  )
  assert.equal(result.added, 1)
  assert.deepEqual(
    result.items.map((i) => i.quantity),
    [2, 504, 1.008],
  )
  assert.equal(service.listPantry().length, 5)
})
