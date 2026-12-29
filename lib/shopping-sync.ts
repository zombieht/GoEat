import 'server-only'
import { db } from './db/client'
import { meals, shoppingItems, pantryItems } from './db/schema'
import { getSettings } from './settings'
import { nowSec, todayLocal } from './time'
import { and, eq } from 'drizzle-orm'
import {
  fmtQuantity,
  normalizePantryInput,
  type PantryInput,
  type PantryLocation,
} from './pantry'
import { purchaseHint, shoppingSection } from './shopping-rules'

export const MAX_SYNC_ITEMS = 50

type SyncableRow = Parameters<typeof shoppingSection>[0] & {
  displayNeed: number | null
  displayAmount: number | null
  displayUnit: string
}
type CopyableRow = SyncableRow & { unit: string }
type StockInput = Pick<PantryInput, 'name' | 'quantity' | 'unit' | 'location'>

export function isShoppingCandidate(row: SyncableRow) {
  return ['food', 'aromatics', 'manual'].includes(shoppingSection(row))
}

export function formatShoppingCopyText(
  items: CopyableRow[],
  header: string,
  zh: boolean,
): string {
  const lines: string[] = []
  for (const row of items) {
    if (row.state === 'checked' || !isShoppingCandidate(row)) continue
    const hint = purchaseHint(row.name, row.need, row.unit, zh)
    const amount =
      row.displayNeed === null
        ? ''
        : fmtQuantity(row.displayNeed, row.displayUnit)
    const detail =
      hint && amount
        ? zh
          ? `${hint}（${amount}）`
          : `${hint} (${amount})`
        : hint || amount
    lines.push(`- ${row.name} ${detail}`.trimEnd())
  }
  return lines.length ? [header, ...lines].join('\n') : ''
}

const manualAmount =
  /(\d+(?:\.\d+)?)\s*(千克|公斤|毫升|kg|ml|g|l|pcs|boxes|box|bags?|bottles?|克|斤|升|个|条|颗|粒|片|盒|瓶|块|包|袋|只|根|支|把|头|瓣|枚|勺|张|杯|罐|棵|碗|份|箱)/i

function inferLocation(name: string): PantryLocation {
  if (/玉米|奶油|黄油/.test(name)) return 'fridge'
  if (/肉|虾|鱼|速冻|排骨|鸡翅|鸡腿|牛排/.test(name)) return 'freezer'
  if (/大米|米$|面$|米粉|面粉|面条|油$|盐|酱|醋|糖|干货|生抽|老抽/.test(name))
    return 'pantry'
  return 'fridge'
}

export function shoppingRowToPantryDraft(row: SyncableRow) {
  const section = shoppingSection(row)
  let name = row.name.trim()
  let quantity = row.displayNeed ?? row.displayAmount
  let unit = row.displayUnit || null
  if (row.key.startsWith('manual:')) {
    const match = name.match(manualAmount)
    const rest = match && name.replace(match[0], '').replace(/\s+/g, ' ').trim()
    name = rest || name
    quantity = match && rest ? Number(match[1]) : null
    unit = match && rest ? match[2] : null
  }
  return {
    key: row.key,
    name,
    quantity,
    unit,
    location: inferLocation(name),
    defaultSelected:
      !row.staple && (section === 'food' || section === 'manual'),
  }
}

// 以克、毫升为基准，合并时保留原库存单位。
function measure(unit: string | null): [string, number] {
  const value = unit?.trim().toLowerCase() ?? ''
  switch (value) {
    case '斤':
      return ['克', 500]
    case '公斤':
    case '千克':
    case 'kg':
      return ['克', 1000]
    case 'g':
      return ['克', 1]
    case '升':
    case 'l':
      return ['毫升', 1000]
    case 'ml':
      return ['毫升', 1]
    default:
      return [value, 1]
  }
}

export function completeShoppingAndSyncPantry(
  mealId: string,
  userId: string,
  options: { checkKeys: string[]; pantryItems: StockInput[] },
): { checked: number; synced: number } {
  return db.transaction(
    (tx) => {
      const settings = getSettings()
      if (!settings.shoppingEnabled) throw new Error('shoppingDisabled')
      const meal = tx.select().from(meals).where(eq(meals.id, mealId)).get()
      if (!meal) throw new Error('mealNotFound')
      if (meal.status === 'cancelled') throw new Error('mealCancelled')
      if (options.pantryItems.length > MAX_SYNC_ITEMS)
        throw new Error('tooManyItems')

      let checked = 0
      for (const key of new Set(options.checkKeys)) {
        if (key.startsWith('manual:')) {
          checked += tx
            .update(shoppingItems)
            .set({ state: 'checked' })
            .where(
              and(eq(shoppingItems.mealId, mealId), eq(shoppingItems.key, key)),
            )
            .run().changes
        } else {
          tx.insert(shoppingItems)
            .values({ mealId, key, state: 'checked' })
            .onConflictDoUpdate({
              target: [shoppingItems.mealId, shoppingItems.key],
              set: { state: 'checked' },
            })
            .run()
          checked++
        }
      }

      const today = todayLocal(settings.timezone)
      const stock = options.pantryItems.length
        ? tx.select().from(pantryItems).all()
        : []
      for (const raw of options.pantryItems) {
        const parsed = normalizePantryInput(raw)
        if (!parsed.ok) throw new Error(parsed.error)
        const { name, quantity, unit, location } = parsed.value
        const matches = stock.filter(
          (item) => item.name.toLowerCase() === name.toLowerCase(),
        )
        const [base, factor] = measure(unit)
        const existing =
          matches.find(
            (item) =>
              item.quantity !== null &&
              item.quantity > 0 &&
              (!item.expiresOn || item.expiresOn >= today) &&
              quantity !== null &&
              measure(item.unit)[0] === base,
          ) ?? matches.find((item) => item.quantity === 0)
        if (!existing) {
          // 数量不明或单位不兼容时独立记录，避免覆盖旧库存。
          stock.push(
            tx
              .insert(pantryItems)
              .values({ name, quantity, unit, location, createdBy: userId })
              .returning()
              .get(),
          )
          continue
        }
        const patch: Partial<typeof existing> = { updatedAt: nowSec() }
        if (existing.quantity === 0) {
          Object.assign(patch, { quantity, unit, location, expiresOn: null })
        } else if (existing.quantity !== null && quantity !== null) {
          const total =
            existing.quantity + (quantity * factor) / measure(existing.unit)[1]
          if (total > 99_999) throw new Error('quantityInvalid')
          patch.quantity = Number(total.toFixed(6))
        }
        tx.update(pantryItems)
          .set(patch)
          .where(eq(pantryItems.id, existing.id))
          .run()
        Object.assign(existing, patch)
      }
      return { checked, synced: options.pantryItems.length }
    },
    { behavior: 'immediate' },
  )
}
