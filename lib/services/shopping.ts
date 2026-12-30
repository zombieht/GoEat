import 'server-only'
import { and, eq, ne, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/lib/db/client'
import { meals, settings, shoppingItems, syncClock } from '@/lib/db/schema'
import { getMealDetail } from '@/lib/meals'
import { getSettings, getSettingsMap } from '@/lib/settings'
import { shoppingList } from '@/lib/shopping'
import {
  manualItem,
  shoppingSection,
  stapleKey,
  type ShoppingState,
} from '@/lib/shopping-rules'
import { todayLocal } from '@/lib/time'
import { listPantry } from './pantry'
import type { ServiceResult } from './meals'

export const shoppingCommandSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('add'),
    label: z.string().trim().min(1).max(80),
  }),
  z.object({
    action: z.literal('staple'),
    name: z.string().trim().min(1).max(40),
    enabled: z.boolean(),
  }),
  z.object({
    action: z.enum(['open', 'checked', 'hidden', 'auto']),
    key: z.string().min(1).max(150),
  }),
])

export type ShoppingCommand = z.input<typeof shoppingCommandSchema>

export type MealShoppingRow = ReturnType<
  typeof shoppingList
>['rows'][number] & {
  state: ShoppingState
  synced?: boolean
}

export function purchaseKey(
  row: Pick<MealShoppingRow, 'name' | 'unit' | 'amount'>,
) {
  return JSON.stringify([row.name, row.unit, row.amount])
}

export type MealShoppingData = {
  mealId: string
  mealTitle: string | null
  mealType: 'breakfast' | 'lunch' | 'dinner'
  items: MealShoppingRow[]
  missing: string[]
}

/** 计算指定饭局的采购清单并合并数据库中的状态与手动补充项。 */
export function getMealShopping(
  mealId: string,
): ServiceResult<MealShoppingData> {
  const preferences = getSettingsMap()
  const cfg = getSettings(preferences)
  if (!cfg.shoppingEnabled) return { ok: false, code: 'shoppingDisabled' }
  const detail = getMealDetail(mealId)
  if (!detail) return { ok: false, code: 'mealNotFound' }
  if (detail.meal.status === 'cancelled')
    return { ok: false, code: 'mealCancelled' }

  const { rows, missing } = shoppingList(
    detail.orders,
    listPantry(),
    todayLocal(cfg.timezone),
    preferences,
  )
  const stored = db
    .select()
    .from(shoppingItems)
    .where(eq(shoppingItems.mealId, mealId))
    .all()
  const states = new Map(stored.map((s) => [s.key, s.state]))
  // synced 是内部状态，外部清单和开放 API 仍按已买展示。
  function purchaseState(
    key: string,
  ): Pick<MealShoppingRow, 'state' | 'synced'> {
    const state = states.get(key) ?? 'auto'
    return state === 'synced'
      ? { state: 'checked' as const, synced: true }
      : { state }
  }
  // 入库会改变缺口，不能因此丢失本餐采购状态。兼容旧版含缺口的键。
  const items: MealShoppingRow[] = rows.map((row) => {
    const stable = purchaseKey(row)
    const key = states.has(stable) || !states.has(row.key) ? stable : row.key
    const purchase = purchaseState(key)
    return {
      ...row,
      key,
      ...purchase,
      ...(row.need === 0 && purchase.state !== 'auto'
        ? { displayNeed: row.displayAmount }
        : {}),
    }
  })
  for (const s of stored) {
    if (!s.label) continue
    const purchase = purchaseState(s.key)
    items.push({ ...manualItem(s.key, s.label, purchase.state), ...purchase })
  }
  return {
    ok: true,
    value: {
      mealId,
      mealTitle: detail.meal.title,
      mealType: detail.meal.mealType,
      items,
      missing,
    },
  }
}

/** 开放 API 用的结构化清单序列化。 */
export function shoppingOut(data: MealShoppingData) {
  return {
    mealId: data.mealId,
    missing: data.missing,
    items: data.items.map((row) => ({
      key: row.key,
      name: row.name,
      section: shoppingSection(row),
      state: row.state,
      manual: row.key.startsWith('manual:'),
      amount: row.displayAmount,
      need: row.need === 0 ? 0 : row.displayNeed,
      unit: row.displayUnit,
      staple: row.staple,
      shortage: row.shortage,
      uncertain: row.uncertain,
      stock: row.stock,
      sources: row.sources,
    })),
  }
}

/** 修改采购清单（Server Action 与开放 API 共用）。 */
export function applyShoppingChange(
  mealId: string,
  input: unknown,
): ServiceResult<{ key?: string }> {
  if (typeof mealId !== 'string' || !mealId)
    return { ok: false, code: 'mealNotFound' }
  const parsed = shoppingCommandSchema.safeParse(input)
  if (!parsed.success) return { ok: false, code: 'shoppingActionInvalid' }
  if (!getSettings().shoppingEnabled)
    return { ok: false, code: 'shoppingDisabled' }

  const meal = db
    .select({ id: meals.id, status: meals.status })
    .from(meals)
    .where(eq(meals.id, mealId))
    .get()
  if (!meal) return { ok: false, code: 'mealNotFound' }
  if (meal.status === 'cancelled') return { ok: false, code: 'mealCancelled' }

  const item = parsed.data
  if (item.action === 'staple') {
    db.transaction((tx) => {
      const value = item.enabled ? '1' : '0'
      tx.insert(settings)
        .values({ key: stapleKey(item.name), value })
        .onConflictDoUpdate({ target: settings.key, set: { value } })
        .run()
      tx.insert(syncClock)
        .values({ scope: 'shopping', revision: 1 })
        .onConflictDoUpdate({
          target: syncClock.scope,
          set: { revision: sql`${syncClock.revision} + 1` },
        })
        .run()
    })
    return { ok: true, value: {} }
  }

  if (item.action === 'add') {
    const key = 'manual:' + crypto.randomUUID()
    db.insert(shoppingItems).values({ mealId, key, label: item.label }).run()
    return { ok: true, value: { key } }
  }

  const where = and(
    eq(shoppingItems.mealId, mealId),
    eq(shoppingItems.key, item.key),
    item.action === 'checked' ? ne(shoppingItems.state, 'synced') : undefined,
  )
  if (item.key.startsWith('manual:')) {
    if (item.action === 'auto')
      return { ok: false, code: 'shoppingActionInvalid' }
    if (item.action === 'hidden') db.delete(shoppingItems).where(where).run()
    else db.update(shoppingItems).set({ state: item.action }).where(where).run()
  } else if (item.action === 'auto') {
    db.delete(shoppingItems).where(where).run()
  } else {
    db.insert(shoppingItems)
      .values({ mealId, key: item.key, state: item.action })
      .onConflictDoUpdate({
        target: [shoppingItems.mealId, shoppingItems.key],
        set: { state: item.action },
        setWhere:
          item.action === 'checked'
            ? ne(shoppingItems.state, 'synced')
            : undefined,
      })
      .run()
  }
  return { ok: true, value: { key: item.key } }
}
