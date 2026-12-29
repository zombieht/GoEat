import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before, beforeEach, mock } from 'node:test'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import {
  dishes,
  meals,
  orders,
  reviews,
  users,
  type Meal,
} from '../lib/db/schema'
import { heatmapDays } from '../lib/heatmap'

const dir = mkdtempSync(join(tmpdir(), 'goeat-wall-'))
process.env.DATA_DIR = dir
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'server-only')
      return next('next/dist/compiled/server-only/empty.js', context)
    return next(specifier, context)
  },
})

let db: typeof import('../lib/db/client').db
let getContributions: typeof import('../lib/contributions').getContributions
const today = '2026-04-02'

before(async () => {
  db = (await import('../lib/db/client')).db
  migrate(db, { migrationsFolder: 'drizzle' })
  const { setSetting } = await import('../lib/settings')
  setSetting('timezone', 'Asia/Shanghai')
  getContributions = (await import('../lib/contributions')).getContributions
  mock.timers.enable({
    apis: ['Date'],
    now: Date.parse('2026-04-01T17:00:00Z'),
  })
  db.insert(users)
    .values(['a', 'b'].map((id) => ({ id, name: id, passwordHash: '-' })))
    .run()
  db.insert(dishes)
    .values([
      { id: 'egg', name: '蒸蛋', imagePath: 'egg.webp' },
      { id: 'rice', name: '米饭' },
      { id: 'soup', name: '汤', status: 'archived' },
      { id: 'tea', name: '茶' },
    ])
    .run()
})

beforeEach(() => {
  db.delete(meals).run()
})
after(() => {
  mock.timers.reset()
  hooks.deregister()
  db?.$client.close()
  rmSync(dir, { recursive: true, force: true })
})

function meal(
  id: string,
  date: string,
  status: Meal['status'] = 'done',
  time = 12,
  cookId: string | null = 'a',
) {
  const diningTime = Date.parse(date) / 1000 + time * 3600
  db.insert(meals)
    .values({
      id,
      date,
      status,
      title: id,
      cookId,
      diningTime,
      orderDeadline: diningTime - 60,
      mealType: time < 10 ? 'breakfast' : time < 16 ? 'lunch' : 'dinner',
    })
    .run()
}

function order(mealId: string, dishId = 'egg', userId = 'a', date = today) {
  db.insert(orders)
    .values({ mealId, dishId, userId, createdAt: Date.parse(date) / 1000 })
    .run()
}

test('取消的饭局不贡献点菜、掌勺、评分、菜单和家庭排行', () => {
  meal('cancel', today, 'cancelled')
  order('cancel')
  db.insert(reviews).values({ mealId: 'cancel', userId: 'b', rating: 5 }).run()
  const data = getContributions()
  assert.equal(data.today, today)
  const member = data.members.find((m) => m.id === 'a')!
  assert.equal(member.cookTotal + member.orderTotal + member.streak, 0)
  assert.equal(member.ratingCount + member.fiveStarCount, 0)
  assert.equal(member.avgRating, null)
  assert.equal(member.monthAvgRating, null)
  assert.deepEqual(data.summary, {
    mealsTotal: 0,
    monthMealsTotal: 0,
    dishesTotal: 0,
    monthDishesTotal: 0,
  })
  assert.deepEqual(data.mealsByDate, {})
  assert.deepEqual(data.topDishes, [])
  assert.deepEqual(data.monthTopDishes, [])
})

test('按家庭下单日计算活跃，按用餐月统计菜品与加权掌勺评分', () => {
  meal('old', '2026-03-31')
  meal('new', '2026-04-01')
  meal('now', today, 'cooking')
  order('old', 'egg', 'a', '2026-03-31')
  order('new', 'egg', 'a', '2026-03-31T16:01:00Z')
  order('new', 'rice', 'a', '2026-04-01')
  order('new', 'egg', 'b', '2026-03-31T15:59:00Z')
  db.insert(reviews)
    .values([
      { mealId: 'old', userId: 'b', rating: 5 },
      { mealId: 'new', userId: 'a', rating: 4 },
      { mealId: 'new', userId: 'b', rating: 5 },
    ])
    .run()
  const data = getContributions()
  const [a, b] = data.members
  assert.deepEqual(
    [a.cookTotal, a.monthCookTotal, a.orderTotal, a.monthOrderTotal, a.streak],
    [3, 2, 2, 1, 3],
  )
  assert.deepEqual([b.orderTotal, b.monthOrderTotal], [1, 0])
  assert.deepEqual(
    [
      a.avgRating,
      a.ratingCount,
      a.fiveStarCount,
      a.monthAvgRating,
      a.monthRatingCount,
    ],
    [4.7, 3, 2, 4.5, 2],
  )
  assert.deepEqual(data.summary, {
    mealsTotal: 3,
    monthMealsTotal: 2,
    dishesTotal: 3,
    monthDishesTotal: 2,
  })
  assert.deepEqual(data.topDishes[0], {
    id: 'egg',
    name: '蒸蛋',
    imagePath: 'egg.webp',
    count: 2,
    lastDate: '2026-04-01',
  })
  assert.deepEqual(
    data.monthTopDishes.map((d) => d.count),
    [1, 1],
  )
  const entry = data.mealsByDate['2026-04-01'][0]
  assert.deepEqual(entry.dishes.sort(), ['米饭', '蒸蛋'])
  assert.deepEqual(
    [entry.cookId, entry.cookName, entry.avgRating, entry.reviewCount],
    ['a', 'a', 4.5, 2],
  )
})

test('菜单包含窗口首日、无订单的掌勺和有订单的待开餐饭局，按用餐时间排序', () => {
  const first = heatmapDays(today, 18)[0]
  meal('early', '2025-01-01')
  meal('first', first)
  meal('dinner', today, 'ordering', 18, null)
  meal('empty', today, 'ordering')
  meal('breakfast', today, 'cooking', 8, null)
  order('dinner')
  const data = getContributions()
  assert.equal(data.mealsByDate['2025-01-01'], undefined)
  assert.equal(data.mealsByDate[first][0].id, 'first')
  assert.deepEqual(
    data.mealsByDate[today].map((m) => m.id),
    ['breakfast', 'dinner'],
  )
  assert.equal(data.mealsByDate[today][0].cookName, null)
  assert.equal(data.summary.mealsTotal, 3)
})

test('好久没吃只含超过 30 天且至少点过两餐的在售菜，取消餐不刷新日期', () => {
  meal('old', '2026-02-01')
  meal('31', '2026-03-02')
  meal('30', '2026-03-03')
  meal('cancel', today, 'cancelled')
  for (const dish of ['egg', 'rice', 'soup', 'tea'])
    order('old', dish, 'a', '2026-02-01')
  order('old', 'tea', 'b', '2026-02-01')
  order('31', 'egg', 'a', '2026-03-02')
  order('31', 'soup', 'a', '2026-03-02')
  order('30', 'rice', 'a', '2026-03-03')
  order('cancel')
  const data = getContributions()
  assert.deepEqual(data.nostalgicDishes, [
    { id: 'egg', name: '蒸蛋', imagePath: 'egg.webp', count: 2, daysSince: 31 },
  ])
  assert.equal(data.topDishes[0].id, 'rice')
  assert.equal(data.members[0].streak, 0)
})

test('今天未活跃时从昨天回溯，跨月连续天数不被本月范围截断', () => {
  meal('march', '2026-03-31')
  meal('april', '2026-04-01', 'ordering')
  order('april', 'rice', 'a', '2026-04-01')
  const [a] = getContributions().members
  assert.equal(a.streak, 2)
  assert.equal(a.monthCookTotal, 0)
  assert.equal(a.monthOrderTotal, 1)
})

test('招牌菜和回味列表各取五道，同次数分别优先最近和最久未吃的菜', () => {
  meal('start', '2026-01-01')
  for (let i = 1; i <= 6; i++) {
    const id = 'dish' + i
    db.insert(dishes).values({ id, name: id }).run()
    meal(id, '2026-02-0' + i)
    order('start', id, 'a', '2026-01-01')
    order(id, id, 'a', '2026-02-0' + i)
  }
  const data = getContributions()
  assert.deepEqual(
    data.topDishes.map((d) => d.id),
    ['dish6', 'dish5', 'dish4', 'dish3', 'dish2'],
  )
  assert.deepEqual(
    data.nostalgicDishes.map((d) => d.id),
    ['dish1', 'dish2', 'dish3', 'dish4', 'dish5'],
  )
  assert.deepEqual(data.monthTopDishes, [])
})
