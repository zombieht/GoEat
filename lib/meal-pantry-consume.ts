import { eq } from 'drizzle-orm'
import { db } from './db/client'
import { pantryItems, type PantryItem } from './db/schema'
import { shoppingList } from './shopping'
import { clovesPerHead } from './shopping-rules'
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

// 与采购清单的食材别名保持一致。
const aliases = new Map(
  Object.entries({
    番茄: '西红柿',
    马铃薯: '土豆',
    食盐: '盐',
    食用盐: '盐',
    蒜: '大蒜',
    蒜头: '大蒜',
    蒜瓣: '大蒜',
    姜: '生姜',
    猪五花肉: '五花肉',
  }),
)

function measure(name: string, unit: string | null): [string, number] {
  const key = unit?.trim().toLowerCase() ?? ''
  if (name === '大蒜' && key === '头') return ['瓣', clovesPerHead]
  switch (key) {
    case '千克':
    case '公斤':
    case 'kg':
      return ['克', 1000]
    case '斤':
      return ['克', 500]
    case 'g':
      return ['克', 1]
    case '升':
    case 'l':
      return ['毫升', 1000]
    case 'ml':
      return ['毫升', 1]
    default:
      return [key, 1]
  }
}

const round = (value: number) => Number(value.toFixed(6))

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
    const key = item.name.trim().toLowerCase()
    const name = aliases.get(key) ?? key
    const list = batches.get(name) ?? []
    list.push(item)
    batches.set(name, list)
  }

  const suggestions: ConsumeSuggestion[] = []
  for (const [name, items] of batches) {
    const needs = rows.filter(
      (row) => row.name === name && !row.staple && row.amount !== 0,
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
      remaining.set(unit, round(amount - deductAmount * factor))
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
          defaultChecked: true,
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
