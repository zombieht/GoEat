import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before, beforeEach } from 'node:test'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import {
  dishes,
  meals,
  orders,
  pantryItems,
  users,
  type User,
} from '../lib/db/schema'

const dir = mkdtempSync(join(tmpdir(), 'goeat-consume-'))
process.env.DATA_DIR = dir
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'server-only')
      return next('next/dist/compiled/server-only/empty.js', context)
    if (
      ['@/lib/auth/user', '@/lib/i18n/server', 'next/cache'].includes(specifier)
    )
      return { shortCircuit: true, url: import.meta.url }
    return next(specifier, context)
  },
})

let db: typeof import('../lib/db/client').db
let consume: typeof import('../lib/meal-pantry-consume')
let actions: typeof import('../lib/actions/meal-consume')
let owner: User
let cook: User
let me: User | null
const paths: string[] = []
export const getCurrentUser = async () => me
export const getT = async () => (key: string) => key
export const revalidatePath = (path: string) => paths.push(path)

before(async () => {
  db = (await import('../lib/db/client')).db
  migrate(db, { migrationsFolder: 'drizzle' })
  consume = await import('../lib/meal-pantry-consume')
  actions = await import('../lib/actions/meal-consume')
  owner = db
    .insert(users)
    .values({ name: '创建者', passwordHash: '-' })
    .returning()
    .get()
  cook = db
    .insert(users)
    .values({ name: '掌勺', passwordHash: '-' })
    .returning()
    .get()
  db.insert(dishes)
    .values({ id: 'dish', name: '蒸蛋', instructions: '食材：鸡蛋2个' })
    .run()
})

beforeEach(() => {
  me = owner
  paths.length = 0
  db.delete(meals).run()
  db.delete(pantryItems).run()
  db.insert(meals)
    .values({
      id: 'meal',
      mealType: 'lunch',
      date: today,
      diningTime: 100,
      orderDeadline: 90,
      status: 'cooking',
      createdBy: owner.id,
      cookId: cook.id,
    })
    .run()
  db.insert(orders)
    .values({ mealId: 'meal', dishId: 'dish', userId: owner.id })
    .run()
  db.insert(pantryItems)
    .values({ ...stock('鸡蛋', 5, '个'), updatedAt: 1 })
    .run()
})

after(() => {
  hooks.deregister()
  db?.$client.close()
  rmSync(dir, { recursive: true, force: true })
})

const today = '2026-12-29'
const stock = (
  name: string,
  quantity: number | null,
  unit: string | null,
  expiresOn: string | null = null,
) => ({ id: name, name, quantity, unit, expiresOn })
const dish = (text: string, name = '甲') => ({
  dishId: name,
  dishName: name,
  dishInstructions: '食材：' + text,
  quantity: 3,
})

test('同一道菜只计一份，合并菜谱卡与文本中的同义食材及来源', () => {
  const first = dish('番茄2个')
  const second = {
    ...dish('番茄5个', '乙'),
    dishRecipeCard: {
      difficulty: null,
      servings: '',
      steps: [],
      ingredients: [{ name: '西红柿', amount: 1, unit: '个' }],
    },
  }
  assert.deepEqual(
    consume.computeMealPantryConsume(
      [first, first, second],
      [stock('番茄', 4, '个')],
      today,
    ),
    [
      {
        pantryId: '番茄',
        name: '番茄',
        currentQuantity: 4,
        unit: '个',
        deductAmount: 3,
        nextQuantity: 1,
        sources: ['甲', '乙'],
        defaultChecked: true,
      },
    ],
  )
})

test('质量、体积和蒜瓣换算到库存单位，模糊或不兼容的库存提示用完', () => {
  const rows = consume.computeMealPantryConsume(
    [dish('猪五花肉250克、土豆1斤、牛奶250ml、蒜瓣3瓣、姜2片、鸡蛋1个')],
    [
      stock('五花肉', 2, '斤'),
      stock('马铃薯', 1, 'kg'),
      stock('牛奶', 1, 'L'),
      stock('大蒜', 1, '头'),
      stock('生姜', 1, '块'),
      stock('鸡蛋', null, null),
    ],
    today,
  )
  assert.deepEqual(
    rows.map((s) => [s.deductAmount, s.nextQuantity]),
    [
      [0.5, 1.5],
      [0.5, 0.5],
      [0.25, 0.75],
      [0.3, 0.7],
      [0.25, 0.75],
      [null, 0],
    ],
  )
})

test('跳过过期、已用完及自定义常备品，今天到期的库存优先扣减', () => {
  const rows = consume.computeMealPantryConsume(
    [dish('鸡蛋3个、食盐1克、葱1根、牛奶1瓶、白菜1颗')],
    [
      stock('鸡蛋', 4, '个'),
      { ...stock('鸡蛋', 2, '个', today), id: '早' },
      stock('盐', 5, '克'),
      stock('葱', 2, '根'),
      stock('牛奶', 1, '瓶', '2026-12-28'),
      stock('白菜', 0, '颗'),
    ],
    today,
    new Map([['shopping.staple.葱', '1']]),
  )
  assert.deepEqual(
    rows.map((s) => [s.pantryId, s.nextQuantity]),
    [
      ['早', 0],
      ['鸡蛋', 3],
    ],
  )
})

const deductions = [{ pantryId: '鸡蛋', nextQuantity: 3 }]
const state = () => [
  db.select().from(meals).get()?.status,
  db.select().from(pantryItems).get()?.quantity,
]

test('未登录或非管理者无法读建议或完成饭局，管理员可以跳过', async () => {
  for (me of [null, { ...owner, id: 'other', isAdmin: false }]) {
    const error = me ? 'err.cookOrAdmin' : 'err.loginRequired'
    assert.deepEqual(await actions.getMealConsumeSuggestions('meal'), {
      ok: false,
      error,
    })
    assert.deepEqual(await actions.finishMealWithConsume('meal', deductions), {
      ok: false,
      error,
    })
  }
  assert.deepEqual(state(), ['cooking', 5])
  me = { ...owner, id: 'admin', isAdmin: true }
  assert.deepEqual(await actions.finishMealWithConsume('meal', []), {
    ok: true,
    updated: 0,
  })
  assert.deepEqual(state(), ['done', 5])
})

test('创建者获取建议，掌勺人确认后更新库存与时间，拒绝重复提交', async () => {
  const result = await actions.getMealConsumeSuggestions('meal')
  assert.ok(result.ok)
  assert.equal(result.suggestions[0].nextQuantity, 3)
  me = cook
  assert.deepEqual(await actions.finishMealWithConsume('meal', deductions), {
    ok: true,
    updated: 1,
  })
  assert.deepEqual(state(), ['done', 3])
  assert.ok(db.select().from(pantryItems).get()!.updatedAt > 1)
  assert.deepEqual(paths, ['/meals/meal', '/meals', '/home', '/pantry'])
  assert.equal(
    (await actions.finishMealWithConsume('meal', deductions)).ok,
    false,
  )
})

test('拒绝非法数量、超长批次、重复行和过时的建议', async () => {
  for (const input of [
    ...[-1, 100000, Infinity, NaN, 4].map((nextQuantity) => [
      { pantryId: '鸡蛋', nextQuantity },
    ]),
    Array(51).fill(deductions[0]),
    [...deductions, ...deductions],
  ])
    assert.equal((await actions.finishMealWithConsume('meal', input)).ok, false)
  assert.deepEqual(state(), ['cooking', 5])
})

test('负数导致整批回滚，库存写入失败时饭局也不完成', async () => {
  assert.throws(
    () =>
      consume.applyPantryDeductions([
        ...deductions,
        { pantryId: 'x', nextQuantity: -1 },
      ]),
    RangeError,
  )
  assert.deepEqual(state(), ['cooking', 5])
  db.$client.exec(
    "CREATE TRIGGER fail_update BEFORE UPDATE ON pantry_items BEGIN SELECT RAISE(ABORT, '失败'); END",
  )
  try {
    assert.equal(
      (await actions.finishMealWithConsume('meal', deductions)).ok,
      false,
    )
    assert.deepEqual(state(), ['cooking', 5])
  } finally {
    db.$client.exec('DROP TRIGGER fail_update')
  }
})

test('经典焦糖布丁核销三枚鸡蛋和 250 毫升牛奶，跳过清水和常备糖', () => {
  const pudding = {
    ...dish('', '经典焦糖布丁'),
    dishRecipeCard: {
      difficulty: null,
      servings: '',
      steps: [],
      ingredients: [
        { name: '全蛋', amount: 2, unit: '个' },
        { name: '蛋黄', amount: 1, unit: '个' },
        { name: '纯牛奶', amount: 250, unit: '毫升' },
        { name: '清水（煮焦糖用）', amount: 20, unit: '毫升' },
        { name: '细砂糖（布丁液）', amount: 30, unit: '克' },
        { name: '细砂糖（焦糖）', amount: 40, unit: '克' },
      ],
    },
  }
  const rows = consume.computeMealPantryConsume(
    [pudding],
    [
      stock('鸡蛋', 5, '枚'),
      stock('牛奶', 500, '毫升'),
      stock('清水', 100, '毫升'),
      stock('白糖', 100, '克'),
    ],
    today,
  )
  assert.deepEqual(
    rows.map((i) => [i.name, i.deductAmount, i.nextQuantity]),
    [
      ['鸡蛋', 3, 2],
      ['牛奶', 250, 250],
    ],
  )
  const [milk] = consume.computeMealPantryConsume(
    [dish('牛奶250ml')],
    [stock('鲜牛奶（冷藏）', 1, 'L')],
    today,
  )
  assert.equal(milk.nextQuantity, 0.75)
})

test('核销跳过微量用法和常备调料，不默认勾选不兼容或未知数量的库存', () => {
  const rows = consume.computeMealPantryConsume(
    [
      dish(
        '淀粉2克、番茄酱1小勺、蜂蜜1汤匙、柠檬汁2滴、芝麻少许、土豆1个、牛奶1杯、番茄2颗',
      ),
      {
        ...dish('', '乙'),
        dishRecipeCard: {
          ingredients: [{ name: '辣椒', amount: 1, unit: '撮' }],
          steps: [],
          servings: '',
          difficulty: null,
        },
      },
    ],
    [
      stock('淀粉', 1, '袋'),
      stock('番茄酱', 1, '瓶'),
      stock('蜂蜜', 2, '瓶'),
      stock('柠檬汁', 1, '瓶'),
      stock('芝麻', 1, '袋'),
      stock('辣椒', 2, '盒'),
      stock('土豆', 500, '克'),
      stock('牛奶', null, null),
      stock('西红柿', 1, '公斤'),
    ],
    today,
  )
  assert.deepEqual(
    rows.map((r) => [r.name, r.defaultChecked]),
    [
      ['土豆', false],
      ['牛奶', false],
      ['西红柿', false],
    ],
  )
})

test('核销按库存单位扣减计件、两、磅和葱把，分数不重复扣下一批', () => {
  const rows = consume.computeMealPantryConsume(
    [dish('芫荽1棵、小葱2根、地瓜1两、包菜1lb、玉米1只')],
    [
      stock('香菜', 1, '把'),
      { ...stock('香菜', 1, '把'), id: '余' },
      stock('香葱', 1, '把'),
      stock('番薯', 1, '公斤'),
      stock('卷心菜', 500, '克'),
      stock('苞谷', 2, 'pcs'),
    ],
    today,
  )
  assert.deepEqual(
    rows.map((r) => r.nextQuantity),
    [0.833333, 0.666667, 0.95, 46.408, 1],
  )
})
