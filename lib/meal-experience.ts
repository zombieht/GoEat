import type { Meal } from './db/schema'

export const URGENT_WINDOW_SECONDS = 15 * 60

type Timing = Pick<Meal, 'status' | 'orderDeadline' | 'diningTime'>

/** 提前截止沿用原时间，超时后最多补开 15 分钟，最晚到开饭。 */
export function reopenDeadline(meal: Timing, now: number) {
  if (
    meal.status !== 'cooking' &&
    meal.status !== 'cancelled' &&
    !(meal.status === 'ordering' && meal.orderDeadline <= now)
  )
    return null
  if (meal.diningTime <= now) return null
  const deadline = meal.orderDeadline > now ? meal.orderDeadline : now + 15 * 60
  return Math.min(deadline, meal.diningTime)
}

export function homeMealAction(
  meal: Timing & Pick<Meal, 'cookId'>,
  userId: string,
  mine: number,
  now: number,
) {
  if (meal.status === 'done' || meal.status === 'cancelled') return null
  if (meal.cookId === userId) return 'cook'
  if (meal.status !== 'ordering' || meal.orderDeadline <= now) return null
  if (mine > 0) return 'menu'
  return meal.orderDeadline - now <= URGENT_WINDOW_SECONDS ? 'urgent' : 'order'
}
