'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getCurrentUser } from '@/lib/auth/user'
import { db } from '@/lib/db/client'
import type { User } from '@/lib/db/schema'
import { getT, type TFn } from '@/lib/i18n/server'
import {
  applyPantryDeductions,
  computeMealPantryConsume,
  type ConsumeSuggestion,
} from '@/lib/meal-pantry-consume'
import { getMeal, getMealDetail } from '@/lib/meals'
import { updateMealFor } from '@/lib/services/meals'
import { listPantry } from '@/lib/services/pantry'
import { getSettings, getSettingsMap } from '@/lib/settings'
import { todayLocal } from '@/lib/time'

const schema = z
  .array(
    z.object({
      pantryId: z.string().min(1),
      nextQuantity: z.number().finite().min(0).max(99999),
    }),
  )
  .max(50)

type Failure = { ok: false; error: string }

function checkMeal(me: User, mealId: string, t: TFn): Failure | null {
  const meal = getMeal(mealId)
  if (!meal) return { ok: false, error: t('err.mealNotFound') }
  if (!me.isAdmin && meal.createdBy !== me.id && meal.cookId !== me.id)
    return { ok: false, error: t('err.cookOrAdmin') }
  if (meal.status !== 'cooking')
    return { ok: false, error: t('err.saveFailed') }
  return null
}

function suggestionsFor(mealId: string) {
  const detail = getMealDetail(mealId)
  if (!detail) return []
  const settings = getSettingsMap()
  return computeMealPantryConsume(
    detail.orders,
    listPantry(),
    todayLocal(getSettings(settings).timezone),
    settings,
  )
}

export async function getMealConsumeSuggestions(
  mealId: string,
): Promise<{ ok: true; suggestions: ConsumeSuggestion[] } | Failure> {
  const t = await getT()
  const me = await getCurrentUser()
  if (!me) return { ok: false, error: t('err.loginRequired') }
  return (
    checkMeal(me, mealId, t) ?? {
      ok: true,
      suggestions: suggestionsFor(mealId),
    }
  )
}

export async function finishMealWithConsume(
  mealId: string,
  deductions: z.input<typeof schema>,
): Promise<{ ok: true; updated: number } | Failure> {
  const t = await getT()
  const me = await getCurrentUser()
  if (!me) return { ok: false, error: t('err.loginRequired') }
  const parsed = schema.safeParse(deductions)
  if (!parsed.success)
    return { ok: false, error: t('pantry.err.quantityInvalid') }

  // 在同一写事务中复核建议，防止重复提交或用旧余量覆盖刚补充的库存。
  try {
    const result = db.transaction(
      () => {
        const failure = checkMeal(me, mealId, t)
        if (failure) return failure
        if (parsed.data.length) {
          const allowed = new Map(
            suggestionsFor(mealId).map((s) => [s.pantryId, s.nextQuantity]),
          )
          for (const { pantryId, nextQuantity } of parsed.data) {
            if (allowed.get(pantryId) !== nextQuantity)
              return { ok: false, error: t('err.saveFailed') } as const
            allowed.delete(pantryId)
          }
        }
        const meal = updateMealFor(me, mealId, { status: 'done' })
        if (!meal.ok)
          return { ok: false, error: t(`err.${meal.code}`) } as const
        const updated = parsed.data.length
          ? applyPantryDeductions(parsed.data)
          : 0
        return { ok: true, updated } as const
      },
      { behavior: 'immediate' },
    )
    if (!result.ok) return result
    for (const path of [`/meals/${mealId}`, '/meals', '/home', '/pantry'])
      revalidatePath(path)
    return result
  } catch {
    return { ok: false, error: t('err.saveFailed') }
  }
}
