'use server'

import { revalidatePath } from 'next/cache'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { meals, type Meal } from '@/lib/db/schema'
import { getCurrentUser } from '@/lib/auth/user'
import { getMeal } from '@/lib/meals'
import { getT } from '@/lib/i18n/server'
import {
  addOrdersFor,
  createMealFor,
  updateMealFor,
  updateOrderNote,
  type CreateMealInput,
} from '@/lib/services/meals'

export type ActionResult =
  | { ok: true; id?: string }
  | { ok: false; error: string }

export async function createMeal(input: CreateMealInput): Promise<ActionResult> {
  const t = await getT()
  const me = await getCurrentUser()
  if (!me) return { ok: false, error: t('err.loginRequired') }
  const res = createMealFor(me, input)
  if (!res.ok) return { ok: false, error: t(`err.${res.code}`) }
  revalidatePath('/meals')
  revalidatePath('/home')
  return { ok: true, id: res.value.id }
}

export async function deleteMeal(id: string): Promise<ActionResult> {
  const t = await getT()
  const me = await getCurrentUser()
  if (!me) return { ok: false, error: t('err.loginRequired') }
  const meal = getMeal(id)
  if (!meal) return { ok: true }
  if (meal.createdBy !== me.id && !me.isAdmin)
    return { ok: false, error: t('err.onlyCreatorMeal') }
  db.delete(meals).where(eq(meals.id, id)).run()
  revalidatePath('/meals')
  revalidatePath('/home')
  return { ok: true }
}

/** 认领/取消「我来做这顿」（可接管他人） */
export async function toggleCook(id: string): Promise<ActionResult> {
  const t = await getT()
  const me = await getCurrentUser()
  if (!me) return { ok: false, error: t('err.loginRequired') }
  const result = db.transaction(
    () => {
      const meal = getMeal(id)
      if (!meal) return { ok: false, code: 'mealNotFound' } as const
      return updateMealFor(me, id, {
        cook: meal.cookId === me.id ? null : 'me',
      })
    },
    { behavior: 'immediate' },
  )
  if (!result.ok) return { ok: false, error: t(`err.${result.code}`) }
  revalidateMeal(id)
  return { ok: true }
}

export async function setMealStatus(
  id: string,
  status: Meal['status'],
  expectedStatus?: Meal['status'],
): Promise<ActionResult> {
  const t = await getT()
  const me = await getCurrentUser()
  if (!me) return { ok: false, error: t('err.loginRequired') }
  const res = updateMealFor(me, id, {
    status,
    // 网页端恢复点菜时必须携带期望旧状态（缺省用空串确保不匹配任何有效状态）。
    ...(status === 'ordering'
      ? { expectedStatus: (expectedStatus ?? '') as Meal['status'] }
      : {}),
  })
  if (!res.ok) {
    return {
      ok: false,
      error: t(res.code === 'statusInvalid' ? 'err.saveFailed' : `err.${res.code}`),
    }
  }
  revalidateMeal(id)
  return { ok: true }
}

function revalidateMeal(mealId: string) {
  revalidatePath(`/meals/${mealId}`)
  revalidatePath('/meals')
  revalidatePath('/home')
}

/** 一次点上多道菜（「随便来点」一键全点）。已点过的不会重复添加。 */
export async function addOrders(
  mealId: string,
  dishIds: string[],
): Promise<ActionResult> {
  const t = await getT()
  const me = await getCurrentUser()
  if (!me) return { ok: false, error: t('err.loginRequired') }
  const res = addOrdersFor(me, mealId, dishIds)
  if (!res.ok) return { ok: false, error: t(`err.${res.code}`) }
  revalidateMeal(mealId)
  return { ok: true }
}

export async function saveOrderNote(mealId: string, dishId: string, note: string) {
  const me = await getCurrentUser()
  if (!me || !updateOrderNote(me.id, mealId, dishId, note)) return false
  revalidatePath('/meals/' + encodeURIComponent(mealId))
  return true
}
