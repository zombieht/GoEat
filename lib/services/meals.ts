import 'server-only'
import { isOrderQuantity, type QuantityChange } from '@/lib/order-batch'
import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { dishes, meals, orders, type Meal, type User } from '@/lib/db/schema'
import { getSettings } from '@/lib/settings'
import { getMeal } from '@/lib/meals'
import { canRemoveDishForAll } from '@/lib/order-groups'
import { reopenDeadline } from '@/lib/meal-experience'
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

/** 在同一个写事务内检查截止时间和订单归属，不为已取消的订单补建记录。 */
export function updateOrderNote(
  userId: string,
  mealId: string,
  dishId: string,
  note: string,
) {
  if (typeof mealId !== 'string' || typeof dishId !== 'string' ||
      typeof note !== 'string' || note.length > 50) return false
  const value = note.replace(/\s+/g, ' ').trim()
  return db.transaction((tx) => {
    if (orderingGuard(getMeal(mealId))) return false
    return tx.update(orders)
      .set({ note: value || null })
      .where(and(
        eq(orders.mealId, mealId),
        eq(orders.dishId, dishId),
        eq(orders.userId, userId),
      ))
      .run().changes === 1
  }, { behavior: 'immediate' })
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
  dishIds: string[] | string,
  note?: string,
): ServiceResult<{ added: number }> {
  if (note !== undefined && note.length > 50)
    return { ok: false, code: 'noteInvalid' }
  const value = note?.replace(/\s+/g, ' ').trim() || null
  return db.transaction(
    (tx): ServiceResult<{ added: number }> => {
      const guard = orderingGuard(getMeal(mealId))
      if (guard) return { ok: false, code: guard }
      const ids = typeof dishIds === 'string'
        ? [dishIds]
        : [...new Set(dishIds)].slice(0, 20)
      if (ids.length === 0) return { ok: true, value: { added: 0 } }
      const valid = tx
        .select({ id: dishes.id })
        .from(dishes)
        .where(and(inArray(dishes.id, ids), eq(dishes.status, 'active')))
        .all()
      if (typeof dishIds === 'string' && !valid.length)
        return { ok: false, code: 'dishNotFound' }
      let added = 0
      for (const d of valid) {
        const inserted = tx
          .insert(orders)
          .values({
            mealId,
            dishId: d.id,
            userId: user.id,
            quantity: 1,
            note: value,
          })
          .onConflictDoNothing()
          .run().changes
        added += inserted
        // 省略备注时保留原值，更新已有订单不计入新增数。
        if (!inserted && note !== undefined) {
          tx.update(orders)
            .set({ note: value })
            .where(and(
              eq(orders.mealId, mealId),
              eq(orders.dishId, d.id),
              eq(orders.userId, user.id),
            ))
            .run()
        }
      }
      return { ok: true, value: { added } }
    },
    { behavior: 'immediate' },
  )
}

const MEAL_STATUSES: ReadonlySet<string> = new Set([
  'ordering',
  'cooking',
  'done',
  'cancelled',
])

export type MealPatchInput = {
  cook?: 'me' | null
  status?: Meal['status']
  /** 网页端恢复点菜时传入旧状态防止并发误操作；开放 API 可省略 */
  expectedStatus?: Meal['status']
}

/** 原子更新饭局掌勺人与状态（Server Action 与开放 API 共用）。 */
export function updateMealFor(
  user: User,
  mealId: string,
  patch: MealPatchInput,
): ServiceResult<Meal> {
  if (patch.cook === undefined && patch.status === undefined) {
    return { ok: false, code: 'mealPatchInvalid' }
  }
  if (patch.cook !== undefined && patch.cook !== 'me' && patch.cook !== null) {
    return { ok: false, code: 'mealPatchInvalid' }
  }
  if (patch.status !== undefined && !MEAL_STATUSES.has(patch.status)) {
    return { ok: false, code: 'statusInvalid' }
  }

  let notifyCooking = false
  const result = db.transaction(
    (tx): ServiceResult<Meal> => {
      const meal = tx.select().from(meals).where(eq(meals.id, mealId)).get()
      if (!meal) return { ok: false, code: 'mealNotFound' }

      let currentCookId = meal.cookId
      const updates: Partial<Meal> = {}

      if (patch.cook !== undefined) {
        if (meal.status === 'done' || meal.status === 'cancelled') {
          return { ok: false, code: 'mealNotEditable' }
        }
        if (patch.cook === 'me') {
          currentCookId = user.id
          updates.cookId = user.id
        } else {
          if (meal.cookId && meal.cookId !== user.id && !user.isAdmin) {
            return { ok: false, code: 'cookOrAdmin' }
          }
          currentCookId = null
          updates.cookId = null
        }
      }

      if (patch.status !== undefined) {
        const allowed =
          user.isAdmin ||
          meal.createdBy === user.id ||
          currentCookId === user.id
        if (!allowed) return { ok: false, code: 'cookOrAdmin' }

        if (meal.status === 'done' && patch.status !== 'done') {
          return { ok: false, code: 'mealNotEditable' }
        }
        const now = nowSec()
        if (meal.status === 'cancelled') {
          if (patch.status === 'done') return { ok: false, code: 'mealNotEditable' }
          if (patch.status === 'cooking' && meal.diningTime <= now) {
            return { ok: false, code: 'cannotReopen' }
          }
        }

        if (patch.status === 'ordering') {
          if (
            patch.expectedStatus !== undefined &&
            patch.expectedStatus !== meal.status
          ) {
            return { ok: false, code: 'cannotReopen' }
          }
          const deadline = reopenDeadline(meal, now)
          if (deadline !== null) {
            updates.status = 'ordering'
            updates.orderDeadline = deadline
            updates.deadlineReminded = false
          } else {
            return { ok: false, code: 'cannotReopen' }
          }
        } else {
          updates.status = patch.status
          if (patch.status === 'cooking' && meal.status === 'ordering') {
            notifyCooking = true
          }
        }
      }

      const row = tx
        .update(meals)
        .set(updates)
        .where(eq(meals.id, mealId))
        .returning()
        .get()
      return row ? { ok: true, value: row } : { ok: false, code: 'mealNotFound' }
    },
    { behavior: 'immediate' },
  )

  if (result.ok && notifyCooking) notifyMealInBackground('cooking', mealId)
  return result
}
