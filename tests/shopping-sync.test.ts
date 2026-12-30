import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before, beforeEach } from 'node:test'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import {
  meals,
  pantryItems,
  settings,
  shoppingItems,
  syncClock,
  users,
} from '../lib/db/schema'
import { manualItem } from '../lib/shopping-rules'

const dir = mkdtempSync(join(tmpdir(), 'goeat-shopping-sync-'))
process.env.DATA_DIR = dir
const paths: string[] = []
export const requireUser = async () => ({ id: 'u' })
export const revalidatePath = (path: string) => paths.push(path)
export const getLocale = async () => 'zh'
export const getT = async () => () => '清单'
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (
      ['@/lib/auth/user', '@/lib/i18n/server', 'next/cache'].includes(specifier)
    )
      return { shortCircuit: true, url: import.meta.url }
    return next(
      specifier === 'server-only'
        ? 'next/dist/compiled/server-only/empty.js'
        : specifier,
      context,
    )
  },
})
let db: typeof import('../lib/db/client').db
let sync: typeof import('../lib/shopping-sync')
before(async () => {
  db = (await import('../lib/db/client')).db
  sync = await import('../lib/shopping-sync')
  migrate(db, { migrationsFolder: 'drizzle' })
  db.insert(users).values({ id: 'u', name: '测试', passwordHash: '-' }).run()
})
beforeEach(() => {
  db.delete(meals).run()
  db.delete(settings).run()
  db.delete(pantryItems).run()
  db.insert(settings).values({ key: 'shoppingEnabled', value: '1' }).run()
  db.insert(meals)
    .values({
      id: 'm',
      date: '2026-12-28',
      mealType: 'lunch',
      diningTime: 2,
      orderDeadline: 1,
    })
    .run()
})
after(() => {
  hooks.deregister()
  db?.$client.close()
  rmSync(dir, { recursive: true, force: true })
})

const garlic = {
  ...manualItem('garlic', '大蒜', 'auto'),
  need: 6,
  displayNeed: 6,
  unit: '瓣',
  displayUnit: '瓣',
}
const food = {
  ...garlic,
  key: 'beef',
  name: '牛肉',
  need: 500,
  unit: '克',
  displayNeed: 1,
  displayUnit: '斤',
  displayAmount: 2,
}
test('复制仅含待购项，保留实际缺口和中英文购买参考', () => {
  const skipped = [
    { ...food, state: 'checked' as const },
    { ...food, state: 'hidden' as const },
    { ...food, need: 0 },
    { ...food, name: '盐', staple: true },
    manualItem('manual:d', '水', 'checked'),
  ]
  const copy = sync.formatShoppingCopyText
  assert.equal(copy(skipped, '清单', true), '')
  assert.equal(
    copy(
      [...skipped, food, garlic, manualItem('manual:a', '牛奶 2 盒', 'open')],
      '清单',
      true,
    ),
    '清单\n- 牛肉 1 斤\n- 大蒜 约 1 头（6 瓣）\n- 牛奶 2 盒',
  )
  assert.equal(copy([garlic], 'List', false), 'List\n- 大蒜 ≈ 1 head (6 瓣)')
})
test('草稿提取手动数量、保留描述，按缺口和食材推断分区及勾选', () => {
  const draft = sync.shoppingRowToPantryDraft
  const manual = (name: string) => draft(manualItem('manual:a', name, 'open'))
  assert.deepEqual(manual('牛奶 2 盒'), {
    key: 'manual:a',
    name: '牛奶',
    quantity: 2,
    unit: '盒',
    location: 'fridge',
    defaultSelected: true,
  })
  assert.deepEqual(manual('大米 1.5kg 袋装'), {
    key: 'manual:a',
    name: '大米 袋装',
    quantity: 1.5,
    unit: 'kg',
    location: 'pantry',
    defaultSelected: true,
  })
  assert.equal(manual('酸奶').quantity, null)
  assert.equal(manual('酸奶').unit, null)
  assert.equal(draft(garlic).defaultSelected, false)
  assert.equal(
    draft({ ...food, staple: true, shortage: true }).defaultSelected,
    false,
  )
  assert.deepEqual(draft(food), {
    key: 'beef',
    name: '牛肉',
    quantity: 1,
    unit: '斤',
    location: 'freezer',
    defaultSelected: true,
  })
  assert.equal(draft({ ...food, displayNeed: null }).quantity, 2)
})

function stock(name: string, quantity: number | null, unit: string | null) {
  return { name, quantity, unit, location: 'fridge' as const }
}
function revisions() {
  return new Map(
    db
      .select()
      .from(syncClock)
      .all()
      .map((row) => [row.scope, row.revision]),
  )
}
test('批量勾选手动项、已有和新增菜谱项，合并库存并推进两个版本', () => {
  db.insert(shoppingItems)
    .values([
      { mealId: 'm', key: 'manual:a', label: '牛奶' },
      { mealId: 'm', key: 'food' },
    ])
    .run()
  db.insert(pantryItems)
    .values([
      stock('Milk', 1, '升'),
      stock('牛肉', 250, '克'),
      {
        ...stock('豆腐', 0, '块'),
        id: 'old',
        expiresOn: '2020-01-01',
        location: 'freezer',
      },
    ])
    .run()
  const before = revisions()
  const result = sync.completeShoppingAndSyncPantry('m', 'u', {
    checkKeys: ['manual:a', 'manual:missing', 'food', 'new', 'food'],
    pantryItems: [
      stock('milk', 500, '毫升'),
      stock('牛肉', 1, '斤'),
      stock('牛肉', 1, '公斤'),
      stock('豆腐', 2, '盒'),
      stock('鸡蛋', 2, '个'),
      stock('鸡蛋', 3, '个'),
    ],
  })
  assert.deepEqual(result, { checked: 3, synced: 6 })
  const rows = db.select().from(shoppingItems).all()
  assert.equal(rows.length, 3)
  assert.ok(rows.every((row) => row.state === 'checked'))
  assert.equal(rows.find((row) => row.key === 'manual:a')?.label, '牛奶')
  const items = new Map(
    db
      .select()
      .from(pantryItems)
      .all()
      .map((row) => [row.name, row]),
  )
  assert.equal(items.size, 4)
  assert.equal(items.get('Milk')?.quantity, 1.5)
  assert.equal(items.get('牛肉')?.quantity, 1750)
  assert.equal(items.get('鸡蛋')?.quantity, 5)
  assert.equal(items.get('鸡蛋')?.createdBy, 'u')
  const tofu = items.get('豆腐')
  assert.equal(tofu?.id, 'old')
  assert.equal(tofu?.unit, '盒')
  assert.equal(tofu?.quantity, 2)
  assert.equal(tofu?.location, 'fridge')
  assert.equal(tofu?.expiresOn, null)
  for (const scope of ['pantry', 'shopping'])
    assert.ok((revisions().get(scope) ?? 0) > (before.get(scope) ?? 0))
})
test('仅勾选不触碰库存，单位不兼容时保留原库存', () => {
  const milk = stock('牛奶', 2, '盒')
  db.insert(pantryItems).values(milk).run()
  const before = revisions()
  assert.deepEqual(
    sync.completeShoppingAndSyncPantry('m', 'u', {
      checkKeys: ['food'],
      pantryItems: [],
    }),
    { checked: 1, synced: 0 },
  )
  assert.equal(revisions().get('pantry'), before.get('pantry'))
  sync.completeShoppingAndSyncPantry('m', 'u', {
    checkKeys: [],
    pantryItems: [stock('牛奶', 1, '升')],
  })
  assert.equal(db.select().from(pantryItems).all().length, 2)
})
test('无效库存整批回滚，超量、饭局不存在、已取消或关闭开关均拒绝写入', () => {
  const item = stock('鸡蛋', 1, '个')
  const run = (mealId = 'm', pantryItems = [item]) =>
    sync.completeShoppingAndSyncPantry(mealId, 'u', {
      checkKeys: ['food'],
      pantryItems,
    })
  const before = revisions()
  assert.throws(() => run('m', [item, stock(' ', 2, '袋')]), /nameRequired/)
  assert.deepEqual(revisions(), before)
  assert.throws(() => run('m', Array(51).fill(item)), /tooManyItems/)
  assert.throws(() => run('missing'), /mealNotFound/)
  db.update(meals).set({ status: 'cancelled' }).run()
  assert.throws(() => run(), /mealCancelled/)
  db.update(meals).set({ status: 'ordering' }).run()
  db.update(settings).set({ value: '0' }).run()
  assert.throws(() => run(), /shoppingDisabled/)
  assert.deepEqual(db.select().from(shoppingItems).all(), [])
  assert.deepEqual(db.select().from(pantryItems).all(), [])
})

test('购物同步按同义词累加，并按原库存单位双向换算大蒜', () => {
  db.insert(pantryItems)
    .values([
      stock('番茄', 2, '个'),
      stock('纯牛奶', 1, '盒'),
      stock('蒜头', 1, '头'),
    ])
    .run()
  sync.completeShoppingAndSyncPantry('m', 'u', {
    checkKeys: [],
    pantryItems: [
      stock('西红柿', 2, '个'),
      stock('牛奶', 2, '盒'),
      stock('大蒜', 10, '瓣'),
    ],
  })
  const amounts = () =>
    Object.fromEntries(
      db
        .select()
        .from(pantryItems)
        .all()
        .map((row) => [row.name, [row.quantity, row.unit]]),
    )
  assert.deepEqual(amounts(), {
    番茄: [4, '个'],
    纯牛奶: [3, '盒'],
    蒜头: [2, '头'],
  })
  db.delete(pantryItems).run()
  sync.completeShoppingAndSyncPantry('m', 'u', {
    checkKeys: [],
    pantryItems: [stock('大蒜', 5, '瓣'), stock('蒜头', 1, '头')],
  })
  assert.deepEqual(amounts(), { 大蒜: [15, '瓣'] })
})

test('新货不并入过期库存', () => {
  db.insert(pantryItems)
    .values({ ...stock('牛奶', 1, '盒'), expiresOn: '2000-01-01' })
    .run()
  sync.completeShoppingAndSyncPantry('m', 'u', {
    checkKeys: [],
    pantryItems: [stock('牛奶', 2, '盒')],
  })
  const rows = db.select().from(pantryItems).all()
  assert.equal(rows.length, 2)
  assert.equal(rows.find((row) => !row.expiresOn)?.quantity, 2)
})

test('快捷操作读取最新候选，拒绝无效入参并在成功后刷新三页', async () => {
  const { prepareShoppingShortcuts, syncShoppingToPantry } =
    await import('../lib/actions/shopping')
  db.insert(shoppingItems)
    .values([
      { mealId: 'm', key: 'manual:a', label: '牛奶 2 盒' },
      { mealId: 'm', key: 'manual:b', label: '鸡蛋', state: 'checked' },
    ])
    .run()
  const data = await prepareShoppingShortcuts('m')
  assert.ok(data)
  assert.equal(data.text, '清单\n- 牛奶 2 盒')
  assert.deepEqual(data.checkKeys, ['manual:a'])
  assert.equal(data.drafts.length, 2)
  assert.equal(
    (
      await syncShoppingToPantry('m', {
        ...data,
        items: [{ key: 'manual:missing', location: 'fridge' }],
      })
    ).ok,
    false,
  )
  assert.deepEqual(paths, [])
  assert.deepEqual(
    await syncShoppingToPantry('m', {
      ...data,
      items: data.drafts.filter((d) => d.key === 'manual:a'),
    }),
    { ok: true, checked: 1, synced: 1 },
  )
  assert.deepEqual(paths, ['/meals/m/shopping', '/pantry', '/home'])
  const bought = await prepareShoppingShortcuts('m', 'checked')
  assert.equal(bought?.text, '')
  assert.deepEqual(bought?.drafts.map((d) => d.key), ['manual:b'])
})

test('两人分批入库时拒绝旧预览和重复行，已入库项重新勾选不会重复累加', async () => {
  const { prepareShoppingShortcuts, syncShoppingToPantry, changeShopping } =
    await import('../lib/actions/shopping')
  db.insert(shoppingItems).values([
    { mealId: 'm', key: 'manual:a', label: '牛奶 2 盒', state: 'checked' },
    { mealId: 'm', key: 'manual:b', label: '鸡蛋 3 个' },
  ]).run()
  const preview = await prepareShoppingShortcuts('m', 'checked')
  assert.ok(preview)
  assert.deepEqual(preview.drafts.map((d) => d.key), ['manual:a'])
  const submit = () => syncShoppingToPantry('m', { ...preview, items: preview.drafts })
  for (const items of [[], [...preview.drafts, ...preview.drafts]]) {
    assert.deepEqual(await syncShoppingToPantry('m', { ...preview, items }), {
      ok: false, error: 'shoppingActionInvalid',
    })
  }
  assert.deepEqual(await submit(), { ok: true, checked: 0, synced: 1 })
  assert.deepEqual(await submit(), { ok: false, error: 'shopping.stale' })
  await changeShopping('m', { action: 'checked', key: 'manual:a' })
  assert.equal((await prepareShoppingShortcuts('m', 'checked'))?.drafts.length, 0)
  assert.deepEqual((await prepareShoppingShortcuts('m'))?.checkKeys, ['manual:b'])
  assert.equal(db.select().from(pantryItems).get()?.quantity, 2)
  await changeShopping('m', { action: 'open', key: 'manual:a' })
  assert.equal(db.select().from(pantryItems).get()?.quantity, 2)
  assert.equal((await prepareShoppingShortcuts('m', 'checked'))?.drafts.length, 0)
  await changeShopping('m', { action: 'checked', key: 'manual:a' })
  const fresh = await prepareShoppingShortcuts('m', 'checked')
  assert.ok(fresh)
  assert.equal((await syncShoppingToPantry('m', { ...fresh, items: fresh.drafts })).ok, true)
  assert.equal(db.select().from(pantryItems).get()?.quantity, 4)
})

test('旧版已买键入库后保留进度，开放 API 仍返回实际缺口和 checked', async () => {
  const { getMealShopping, shoppingOut, applyShoppingChange } =
    await import('../lib/services/shopping')
  const { prepareShoppingShortcuts, syncShoppingToPantry } =
    await import('../lib/actions/shopping')
  db.$client.exec(`
    INSERT INTO dishes(id,name,instructions) VALUES('veg','冬瓜汤','食材：冬瓜 500 克');
    INSERT INTO orders(id,meal_id,dish_id,user_id) VALUES('order','m','veg','u');
  `)
  const legacyKey = JSON.stringify(['冬瓜', '克', 500, 500])
  db.insert(shoppingItems).values({
    mealId: 'm', key: legacyKey, state: 'checked',
  }).run()
  const preview = await prepareShoppingShortcuts('m', 'checked')
  assert.ok(preview)
  assert.equal(preview.drafts[0]?.key, legacyKey)
  assert.equal((await syncShoppingToPantry('m', { ...preview, items: preview.drafts })).ok, true)
  const result = getMealShopping('m')
  assert.ok(result.ok)
  const [row] = shoppingOut(result.value).items
  assert.equal(row.state, 'checked')
  assert.equal(row.need, 0)
  assert.equal(row.section, 'food')
  assert.notEqual(row.key, legacyKey)
  applyShoppingChange('m', { action: 'checked', key: row.key })
  assert.equal((await prepareShoppingShortcuts('m'))?.drafts.length, 0)
  applyShoppingChange('m', { action: 'open', key: row.key })
  assert.equal((await prepareShoppingShortcuts('m'))?.drafts[0].quantity, 500)
  assert.equal(db.select().from(pantryItems).get()?.quantity, 500)
})

test('旧版清单只标已买时，未入库的项目在库存变化后仍可分批入库', async () => {
  const { prepareShoppingShortcuts, syncShoppingToPantry } =
    await import('../lib/actions/shopping')
  db.$client.exec(`
    INSERT INTO dishes(id,name,instructions) VALUES('soup','汤','食材：土豆 300 克、萝卜 200 克');
    INSERT INTO orders(id,meal_id,dish_id,user_id) VALUES('soupOrder','m','soup','u');
  `)
  db.insert(shoppingItems).values([
    { mealId: 'm', key: JSON.stringify(['土豆', '克', 300, 300]), state: 'open' },
    { mealId: 'm', key: JSON.stringify(['萝卜', '克', 200, 200]), state: 'checked' },
  ]).run()
  const preview = await prepareShoppingShortcuts('m')
  assert.ok(preview)
  assert.deepEqual(await syncShoppingToPantry('m', { ...preview, items: [] }),
    { ok: true, checked: 1, synced: 0 })
  assert.equal(db.select().from(pantryItems).all().length, 0)
  db.insert(pantryItems).values([stock('土豆', 100, '克'), stock('萝卜', 50, '克')]).run()
  const bought = await prepareShoppingShortcuts('m', 'checked')
  assert.deepEqual(bought?.drafts.map(({ name, quantity, unit }) => [name, quantity, unit]), [
    ['土豆', 2, '个'],
    ['萝卜', 150, '克'],
  ])
})

test('菜谱缺口按购买单位向上取整，保留称重食材和手动输入', () => {
  const cases: [string, number, string, number, string][] = [
    ['大白菜', 300, '克', 1, '棵'],
    ['北豆腐', 250, '克', 1, '块'],
    ['牛奶', 250, '毫升', 1, '盒'],
    ['鲜牛奶', 1, 'L', 4, '盒'],
    ['五花肉', 500, '克', 500, '克'],
    ['南瓜', 2, '斤', 2, '斤'],
    ['小白菜', 0.5, 'kg', 2, '把'],
    ['嫩豆腐', 351, 'g', 2, '盒'],
    ['大蒜', 11, '瓣', 2, '头'],
    ['大蒜', 0.5, '头', 0.5, '头'],
    ['生姜', 8, '片', 1, '块'],
    ['香葱', 7, '根', 2, '把'],
    ['大葱', 1, '斤', 3, '根'],
    ['鸡蛋', 110, '克', 2, '个'],
    ['洋葱', 2, '个', 2, '个'],
  ]
  for (const [name, displayNeed, displayUnit, quantity, unit] of cases) {
    const draft = sync.shoppingRowToPantryDraft({ ...food, name, displayNeed, displayUnit })
    assert.deepEqual([draft.quantity, draft.unit], [quantity, unit], name)
  }
  const manual = sync.shoppingRowToPantryDraft(manualItem('manual:a', '大白菜 300 克', 'open'))
  assert.deepEqual([manual.quantity, manual.unit], [300, '克'])
})

test('香草精按滴用时默认不勾选，主动入库只记家里有', () => {
  const draft = sync.shoppingRowToPantryDraft({
    ...food, name: '香草精', displayNeed: 2, displayUnit: '滴',
  })
  assert.equal(draft.defaultSelected, false)
  assert.equal(draft.quantity, null)
  assert.equal(draft.unit, null)
  assert.equal(draft.location, 'pantry')
})

test('入库接受编辑数量与单位，拒绝非法值、伪造名称和重复提交', async () => {
  const { prepareShoppingShortcuts, syncShoppingToPantry } =
    await import('../lib/actions/shopping')
  db.insert(shoppingItems).values({ mealId: 'm', key: 'manual:a', label: '牛奶 2 盒' }).run()
  const preview = await prepareShoppingShortcuts('m')
  assert.ok(preview)
  const item = { ...preview.drafts[0], name: '伪造', quantity: 1.25, unit: ' 升 ' }
  const submit = (patch: Partial<typeof item>) =>
    syncShoppingToPantry('m', { ...preview, items: [{ ...item, ...patch }] })
  for (const patch of [{ quantity: -1 }, { quantity: 100000 }, { unit: '长'.repeat(11) }])
    assert.deepEqual(await submit(patch), { ok: false, error: 'shoppingActionInvalid' })
  assert.deepEqual(await submit({}), { ok: true, checked: 1, synced: 1 })
  assert.deepEqual(await submit({}), { ok: false, error: 'shopping.stale' })
  const row = db.select().from(pantryItems).get()!
  assert.deepEqual([row.name, row.quantity, row.unit], ['牛奶', 1.25, '升'])
})

test('预览显式清空数量和单位时不回填草稿，省略字段时沿用草稿', async () => {
  const { prepareShoppingShortcuts, syncShoppingToPantry } =
    await import('../lib/actions/shopping')
  db.insert(shoppingItems).values([
    { mealId: 'm', key: 'manual:a', label: '牛奶 2 盒' },
    { mealId: 'm', key: 'manual:b', label: '白菜 1 棵' },
  ]).run()
  const preview = await prepareShoppingShortcuts('m')
  assert.ok(preview)
  const result = await syncShoppingToPantry('m', {
    ...preview,
    items: [
      { key: 'manual:a', location: 'fridge', quantity: null, unit: null },
      { key: 'manual:b', location: 'fridge' },
    ],
  })
  assert.ok(result.ok)
  const rows = db.select().from(pantryItems).all()
  assert.deepEqual(rows.map(({ name, quantity, unit }) => [name, quantity, unit]), [
    ['牛奶', null, null],
    ['白菜', 1, '棵'],
  ])
})

test('采购入库复用计件、葱姜和重量换算，保留小数公斤', () => {
  sync.completeShoppingAndSyncPantry('m', 'u', {
    checkKeys: [],
    pantryItems: [
      stock('红薯', 1, '公斤'),
      stock('番薯', 4, '克'),
      stock('包菜', 1, 'lb'),
      stock('卷心菜', 2, '两'),
      stock('姜', 1, '块'),
      stock('生姜', 4, '片'),
      stock('香菜', 1, '把'),
      stock('芫荽', 3, '棵'),
      stock('玉米', 2, 'pcs'),
      stock('苞谷', 1, '颗'),
    ],
  })
  const rows = db.select().from(pantryItems).all()
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.name, r.quantity])), {
    红薯: 1.004,
    包菜: 1.220462,
    姜: 1.5,
    香菜: 1.5,
    玉米: 3,
  })
})
