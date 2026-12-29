import 'server-only'
import { listMembers } from '@/lib/auth/user'
import { db } from '@/lib/db/client'
import { getSettings } from '@/lib/settings'
import { todayLocal } from '@/lib/time'
import { familyDay } from './family-day'
import { heatmapDays } from './heatmap'

export type MemberContribution = {
  id: string
  name: string
  avatarPath: string | null
  cookByDate: Record<string, number>
  orderByDate: Record<string, number>
  cookTotal: number
  orderTotal: number
  monthCookTotal: number
  monthOrderTotal: number
  avgRating: number | null
  ratingCount: number
  fiveStarCount: number
  monthAvgRating: number | null
  monthRatingCount: number
  streak: number
}

export type WallMealEntry = {
  id: string
  date: string
  mealType: 'breakfast' | 'lunch' | 'dinner'
  title: string | null
  cookId: string | null
  cookName: string | null
  dishes: string[]
  avgRating: number | null
  reviewCount: number
}

export type WallDishStat = {
  id: string
  name: string
  imagePath: string | null
  count: number
  lastDate: string
}

export type NostalgicDish = Omit<WallDishStat, 'lastDate'> & {
  daysSince: number
}

const DAY = 86_400_000

// 家庭日期已经确定，按 UTC 日历逐天回退，今天尚无活动时允许从昨天开始。
function currentStreak(member: MemberContribution, today: string) {
  let cursor = Date.parse(today)
  const active = () => {
    const date = new Date(cursor).toISOString().slice(0, 10)
    return member.cookByDate[date] || member.orderByDate[date]
  }
  if (!active()) cursor -= DAY
  let streak = 0
  while (active()) {
    streak++
    cursor -= DAY
  }
  return streak
}

function average(sum: number, count: number) {
  return count ? Math.round((sum * 10) / count) / 10 : null
}

type OrderRow = Pick<WallDishStat, 'id' | 'name' | 'imagePath'> & {
  userId: string
  createdAt: number
  mealId: string
  date: string
  status: string
}

function countDish(stats: Map<string, WallDishStat>, row: OrderRow) {
  const { id, name, imagePath, date } = row
  const dish = stats.get(id)
  if (!dish) {
    stats.set(id, { id, name, imagePath, count: 1, lastDate: date })
    return
  }
  dish.count++
  if (date > dish.lastDate) dish.lastDate = date
}

function topFive(stats: Map<string, WallDishStat>) {
  return [...stats.values()]
    .sort((a, b) => b.count - a.count || b.lastDate.localeCompare(a.lastDate))
    .slice(0, 5)
}

type MealRow = Omit<WallMealEntry, 'dishes' | 'avgRating' | 'cookName'> & {
  status: string
  ratingSum: number
  fiveStars: number
}

export function getContributions() {
  const tz = getSettings().timezone
  const today = todayLocal(tz)
  const month = today.slice(0, 7)
  const weeks = 18
  const firstDay = heatmapDays(today, weeks)[0]
  const summary = {
    mealsTotal: 0,
    monthMealsTotal: 0,
    dishesTotal: 0,
    monthDishesTotal: 0,
  }
  const members = listMembers().map<MemberContribution>(
    ({ id, name, avatarPath }) => ({
      id,
      name,
      avatarPath,
      cookByDate: {},
      orderByDate: {},
      cookTotal: 0,
      orderTotal: 0,
      monthCookTotal: 0,
      monthOrderTotal: 0,
      avgRating: null,
      ratingCount: 0,
      fiveStarCount: 0,
      monthAvgRating: null,
      monthRatingCount: 0,
      streak: 0,
    }),
  )
  const byId = new Map(members.map((member) => [member.id, member]))
  const dishes = new Map<string, WallDishStat>()
  const monthDishes = new Map<string, WallDishStat>()
  const activeDishes = new Set<string>()
  const menus = new Map<string, Set<string>>()
  const toDay = familyDay(tz)
  const orders = db.$client
    .prepare<[], OrderRow>(
      `
    SELECT orders.user_id AS userId, orders.created_at AS createdAt,
           orders.meal_id AS mealId, meals.date, dishes.id, dishes.name,
           dishes.image_path AS imagePath, dishes.status
    FROM orders
    INNER JOIN meals ON meals.id = orders.meal_id
    INNER JOIN dishes ON dishes.id = orders.dish_id
    WHERE meals.status != 'cancelled'
    ORDER BY orders.meal_id
  `,
    )
    .iterate()

  // 同一餐按下单日和成员去重贡献，按菜品去重道次。只保留当前餐的去重集合。
  const participants = new Set<string>()
  const served = new Set<string>()
  let mealId: string | undefined
  for (const row of orders) {
    if (mealId !== row.mealId) {
      mealId = row.mealId
      participants.clear()
      served.clear()
    }
    const day = toDay(row.createdAt)
    const member = byId.get(row.userId)
    const key = day + row.userId
    if (member && !participants.has(key)) {
      participants.add(key)
      member.orderByDate[day] = (member.orderByDate[day] ?? 0) + 1
      member.orderTotal++
      if (day.startsWith(month)) member.monthOrderTotal++
    }
    if (served.has(row.id)) continue
    served.add(row.id)
    countDish(dishes, row)
    summary.dishesTotal++
    if (row.status === 'active') activeDishes.add(row.id)
    if (row.date.startsWith(month)) {
      countDish(monthDishes, row)
      summary.monthDishesTotal++
    }
    if (row.date >= firstDay) {
      if (!menus.has(mealId)) menus.set(mealId, new Set())
      menus.get(mealId)!.add(row.name)
    }
  }

  // 单独聚合评价，避免多人点菜使评分重复计入。掌勺人的均分按评价条数加权。
  const meals = db.$client
    .prepare<[], MealRow>(
      `
    SELECT meals.id, meals.date, meals.meal_type AS mealType, meals.title,
           meals.cook_id AS cookId, meals.status, count(reviews.id) AS reviewCount,
           coalesce(sum(reviews.rating), 0) AS ratingSum,
           count(CASE WHEN reviews.rating = 5 THEN 1 END) AS fiveStars
    FROM meals LEFT JOIN reviews ON reviews.meal_id = meals.id
    WHERE meals.status != 'cancelled'
    GROUP BY meals.id ORDER BY meals.dining_time, meals.id
  `,
    )
    .iterate()
  const mealsByDate: Record<string, WallMealEntry[]> = {}
  const scores = new Map<string, { total: number; month: number }>()
  for (const meal of meals) {
    const { id, date, mealType, title, cookId, reviewCount, ratingSum } = meal
    const cook = cookId ? byId.get(cookId) : undefined
    const thisMonth = date.startsWith(month)
    const cooked = meal.status === 'done' || meal.status === 'cooking'
    if (cooked) {
      summary.mealsTotal++
      if (thisMonth) summary.monthMealsTotal++
      if (cook) {
        cook.cookByDate[date] = (cook.cookByDate[date] ?? 0) + 1
        cook.cookTotal++
        if (thisMonth) cook.monthCookTotal++
      }
    }
    if (cook && reviewCount) {
      const score = scores.get(cook.id) ?? { total: 0, month: 0 }
      score.total += ratingSum
      cook.ratingCount += reviewCount
      cook.fiveStarCount += meal.fiveStars
      if (thisMonth) {
        score.month += ratingSum
        cook.monthRatingCount += reviewCount
      }
      scores.set(cook.id, score)
    }
    if (date < firstDay || (!cooked && !menus.has(id))) continue
    mealsByDate[date] ??= []
    mealsByDate[date].push({
      id,
      date,
      mealType,
      title,
      cookId,
      cookName: cook?.name ?? null,
      dishes: [...(menus.get(id) ?? [])],
      avgRating: average(ratingSum, reviewCount),
      reviewCount,
    })
  }
  for (const member of members) {
    const score = scores.get(member.id)
    if (score) {
      member.avgRating = average(score.total, member.ratingCount)
      member.monthAvgRating = average(score.month, member.monthRatingCount)
    }
    member.streak = currentStreak(member, today)
  }
  members.sort(
    (a, b) => b.cookTotal - a.cookTotal || b.orderTotal - a.orderTotal,
  )

  const nostalgicDishes: NostalgicDish[] = []
  for (const { lastDate, ...dish } of dishes.values()) {
    if (dish.count < 2 || !activeDishes.has(dish.id)) continue
    const daysSince = (Date.parse(today) - Date.parse(lastDate)) / DAY
    if (daysSince > 30) nostalgicDishes.push({ ...dish, daysSince })
  }
  nostalgicDishes.sort((a, b) => b.count - a.count || b.daysSince - a.daysSince)
  return {
    members,
    today,
    weeks,
    summary,
    mealsByDate,
    topDishes: topFive(dishes),
    monthTopDishes: topFive(monthDishes),
    nostalgicDishes: nostalgicDishes.slice(0, 5),
  }
}

export type WallData = ReturnType<typeof getContributions>
