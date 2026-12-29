import 'server-only'
import { isOrderQuantity, type QuantityChange } from '@/lib/order-batch'
import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { dishes, meals, orders, type Meal, type User } from '@/lib/db/schema'
import { getSettings } from '@/lib/settings'
import { getMeal } from '@/lib/meals'
import { canRemoveDishForAll } from '@/lib/order-groups'
import { localDateTimeToSec, nowSec } from '@/lib/time'
import { notifyMealInBackground } from '@/lib/notify/dispatch'
import { isValidDate, isValidTime } from '@/lib/date-input'

/**
 * 饭局 / 点菜的业务逻辑。Server Action 与开放 API 共用；
 * 失败返回错误码（对应 i18n 的 err.<code>），由调用方翻译或转成 API 错误。
 */
export type ServiceResult<T = void> =
  | { ok: true; value: T }
  | { ok: false; code: string }

export type CreateMealInput = {
  mealType: 'breakfast' | 'lunch' | 'dinner'
  date: string
  diningTime: string
  deadline: string
  title?: string | null
}

export function createMealFor(
  user: User,
  input: CreateMealInput,
): ServiceResult<Meal> {
  if (!['breakfast', 'lunch', 'dinner'].includes(input.mealType))
    return { ok: false, code: 'mealType' }
  if (!isValidDate(String(input.date))) return { ok: false, code: 'dateFmt' }
  if (
    !isValidTime(String(input.diningTime)) ||
    !isValidTime(String(input.deadline))
  )
    return { ok: false, code: 'timeFmt' }

  const tz = getSettings().timezone
  const diningSec = localDateTimeToSec(input.date, input.diningTime, tz)
  const deadlineSec = localDateTimeToSec(input.date, input.deadline, tz)
  if (!Number.isFinite(diningSec) || !Number.isFinite(deadlineSec))
    return { ok: false, code: 'dateFmt' }
  if (deadlineSec > diningSec) return { ok: false, code: 'timeFmt' }

  const row = db
    .insert(meals)
    .values({
      title: input.title?.trim().slice(0, 30) || null,
      mealType: input.mealType,
      date: input.date,
      diningTime: diningSec,
      orderDeadline: deadlineSec,
      status: 'ordering',
      isAuto: false,
      createdBy: user.id,
    })
    .returning()
    .get()
  notifyMealInBackground('meal_created', row.id)
  return { ok: true, value: row }
}

function orderingGuard(meal: Meal | undefined): string | null {
  if (!meal) return 'mealNotFound'
  if (meal.status !== 'ordering' || nowSec() >= meal.orderDeadline)
    return 'orderClosed'
  return null
}

/** 按提交顺序处理同一批次的增删，权限与菜品有效性只查询一次。 */
export function applyOrderChanges(
  user: User,
  mealId: string,
  changes: QuantityChange[],
) {
  return db.transaction(
    () => {
      const errors = new Map<string, string>()
      const meal = getMeal(mealId)
      const guard = orderingGuard(meal)
      if (guard) {
        for (const change of changes) errors.set(change.dishId, guard)
        return errors
      }

      const canRemove = canRemoveDishForAll(user, meal?.cookId ?? null)
      const ids = changes.filter((c) => c.quantity === 1).map((c) => c.dishId)
      const active = new Set(
        ids.length
          ? db
              .select({ id: dishes.id })
              .from(dishes)
              .where(and(inArray(dishes.id, ids), eq(dishes.status, 'active')))
              .all()
              .map((row) => row.id)
          : [],
      )
      const insert = db.$client.prepare(`
      INSERT INTO orders(id, meal_id, dish_id, user_id, quantity)
      VALUES (?, ?, ?, ?, 1)
      ON CONFLICT(meal_id, dish_id, user_id) DO UPDATE SET quantity = 1
      WHERE quantity <> 1`)
      const remove = db.$client.prepare(
        'DELETE FROM orders WHERE meal_id = ? AND dish_id = ? AND user_id = ?',
      )
      const removeAll = db.$client.prepare(
        'DELETE FROM orders WHERE meal_id = ? AND dish_id = ?',
      )
      for (const change of changes) {
        const { dishId } = change
        if (change.removeAll) {
          if (canRemove) removeAll.run(mealId, dishId)
          else errors.set(dishId, 'cookOrAdmin')
        } else if (change.quantity === 0) {
          remove.run(mealId, dishId, user.id)
        } else if (!active.has(dishId)) {
          errors.set(dishId, 'dishNotFound')
        } else {
          insert.run(crypto.randomUUID(), mealId, dishId, user.id)
        }
      }
      return errors
    },
    { behavior: 'immediate' },
  )
}

export function setOrderQuantityFor(
  user: User,
  mealId: string,
  dishId: string,
  quantity: unknown,
): ServiceResult<{ quantity: number }> {
  if (!isOrderQuantity(quantity))
    return { ok: false, code: 'orderQuantityInvalid' }
  const code = applyOrderChanges(user, mealId, [{ dishId, quantity }]).get(
    dishId,
  )
  return code ? { ok: false, code } : { ok: true, value: { quantity } }
}

/** 一次点上多道菜（已点过的不会重复添加） */
export function addOrdersFor(
  user: User,
  mealId: string,
  dishIds: string[],
): ServiceResult<{ added: number }> {
  const guard = orderingGuard(getMeal(mealId))
  if (guard) return { ok: false, code: guard }
  const ids = [...new Set(dishIds)].slice(0, 20)
  if (ids.length === 0) return { ok: true, value: { added: 0 } }
  const valid = db
    .select({ id: dishes.id })
    .from(dishes)
    .where(and(inArray(dishes.id, ids), eq(dishes.status, 'active')))
    .all()
  let added = 0
  db.transaction((tx) => {
    for (const d of valid) {
      added += tx
        .insert(orders)
        .values({ mealId, dishId: d.id, userId: user.id, quantity: 1 })
        .onConflictDoNothing()
        .run().changes
    }
  })
  return { ok: true, value: { added } }
}
