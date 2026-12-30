import { eq } from 'drizzle-orm'
import { db } from './db/client'
import { pantryItems, type PantryItem } from './db/schema'
import { isTraceCookingUnit } from './pantry'
import { shoppingList } from './shopping'
import {
  canonicalIngredient,
  pantryMeasure as measure,
  roundQuantity as round,
} from './shopping-rules'
import { nowSec } from './time'

export type ConsumeSuggestion = {
  pantryId: string
  name: string
  currentQuantity: number | null
  unit: string | null
  /** 均以库存单位表示，无法换算时仅建议标记用完。 */
  deductAmount: number | null
  nextQuantity: number
  sources: string[]
  defaultChecked: boolean
}

type Stock = Pick<PantryItem, 'id' | 'name' | 'quantity' | 'unit' | 'expiresOn'>

export function computeMealPantryConsume(
  orders: Parameters<typeof shoppingList>[0],
  stock: Stock[],
  today: string,
  settings: ReadonlyMap<string, string> = new Map(),
): ConsumeSuggestion[] {
  // 复用采购清单对菜谱卡、文本用料、重复点菜及常备品的处理。
  const { rows } = shoppingList(orders, [], today, settings)
  const batches = new Map<string, Stock[]>()
  for (const item of stock) {
    if (item.quantity === 0 || (item.expiresOn && item.expiresOn < today))
      continue
    const name = canonicalIngredient(item.name)
    const list = batches.get(name) ?? []
    list.push(item)
    batches.set(name, list)
  }

  const suggestions: ConsumeSuggestion[] = []
  for (const [name, items] of batches) {
    const needs = rows.filter(
      (row) =>
        row.name === name &&
        !row.staple &&
        !row.trace &&
        !isTraceCookingUnit(row.unit) &&
        row.amount !== 0,
    )
    if (!needs.length) continue
    const remaining = new Map<string, number>()
    for (const need of needs) {
      if (need.amount === null) continue
      const [unit, factor] = measure(name, need.unit)
      remaining.set(unit, (remaining.get(unit) ?? 0) + need.amount * factor)
    }
    const sources = [...new Set(needs.flatMap((need) => need.sources))]
    // 优先分摊到临期且单位兼容的批次，避免把同一份需求扣多次。
    items.sort((a, b) =>
      (a.expiresOn || '9999').localeCompare(b.expiresOn || '9999'),
    )
    const fallback: Stock[] = []
    for (const item of items) {
      const [unit, factor] = measure(name, item.unit)
      const amount = remaining.get(unit)
      if (item.quantity === null || amount === undefined) {
        fallback.push(item)
        continue
      }
      if (!amount) continue
      const deductAmount = Math.min(item.quantity, round(amount / factor))
      // 先在基准单位扣减，避免 1/6 把舍入后又从下一批扣一次。
      remaining.set(unit, Math.max(0, round(amount - item.quantity * factor)))
      suggestions.push({
        pantryId: item.id,
        name: item.name,
        currentQuantity: item.quantity,
        unit: item.unit,
        deductAmount,
        nextQuantity: Math.max(0, round(item.quantity - deductAmount)),
        sources,
        defaultChecked: true,
      })
    }
    if (
      needs.some((need) => need.amount === null) ||
      [...remaining.values()].some((n) => n > 0)
    ) {
      const item = fallback[0]
      if (item)
        suggestions.push({
          pantryId: item.id,
          name: item.name,
          currentQuantity: item.quantity,
          unit: item.unit,
          deductAmount: null,
          nextQuantity: 0,
          sources,
          defaultChecked: false,
        })
    }
  }
  return suggestions
}

export function applyPantryDeductions(
  deductions: Array<{ pantryId: string; nextQuantity: number }>,
): number {
  return db.transaction((tx) => {
    const updatedAt = nowSec()
    let updated = 0
    for (const { pantryId, nextQuantity } of deductions) {
      if (!Number.isFinite(nextQuantity) || nextQuantity < 0)
        throw new RangeError('库存数量无效')
      updated += tx
        .update(pantryItems)
        .set({ quantity: nextQuantity, updatedAt })
        .where(eq(pantryItems.id, pantryId))
        .run().changes
    }
    return updated
  })
}
