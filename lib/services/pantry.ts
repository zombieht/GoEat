import 'server-only'
import { and, asc, eq, inArray, isNotNull, lt, or } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { pantryItems, type PantryItem } from '@/lib/db/schema'
import { mergePantryInput } from '@/lib/pantry-quick'
import { PANTRY_LOCATIONS, type PantryInput, type PantryLocation } from '@/lib/pantry'
import { getSettings } from '@/lib/settings'
import { canonicalIngredient } from '@/lib/shopping'
import { clovesPerHead } from '@/lib/shopping-rules'
import { nowSec, todayLocal } from '@/lib/time'

/** 全部库存：先按快过期排序（没填保质期的排后），再按名称 */
export function listPantry(): PantryItem[] {
  const rows = db
    .select()
    .from(pantryItems)
    .orderBy(asc(pantryItems.name))
    .all()
  return rows.sort((a, b) => {
    if (a.expiresOn && b.expiresOn)
      return a.expiresOn.localeCompare(b.expiresOn)
    if (a.expiresOn) return -1
    if (b.expiresOn) return 1
    return a.name.localeCompare(b.name, 'zh')
  })
}

export function getPantryItem(id: string): PantryItem | undefined {
  return db.select().from(pantryItems).where(eq(pantryItems.id, id)).get()
}

export function createPantryItem(
  input: PantryInput,
  userId: string,
): PantryItem {
  return db
    .insert(pantryItems)
    .values({ ...input, createdBy: userId })
    .returning()
    .get()
}

export function updatePantryItem(
  id: string,
  patch: Partial<PantryInput>,
): PantryItem | undefined {
  return db
    .update(pantryItems)
    .set({ ...patch, updatedAt: nowSec() })
    .where(eq(pantryItems.id, id))
    .returning()
    .get()
}

export function deletePantryItem(id: string): boolean {
  return db.delete(pantryItems).where(eq(pantryItems.id, id)).run().changes > 0
}

export type ClearPantryScope =
  | { mode: 'stale' }
  | { mode: 'locations'; locations: PantryLocation[] }
  | { mode: 'all' }

export function clearPantryItems(scope: ClearPantryScope, today: string): number {
  return db.transaction(
    (tx) => {
      const remove = tx.delete(pantryItems)
      switch (scope.mode) {
        case 'stale': {
          // 与 expiryState 一致，今天到期的食材仍可使用。
          const { quantity, expiresOn } = pantryItems
          const expired = and(isNotNull(expiresOn), lt(expiresOn, today))
          return remove.where(or(eq(quantity, 0), expired)).run().changes
        }
        case 'locations': {
          const locations = PANTRY_LOCATIONS.filter((loc) =>
            scope.locations.includes(loc),
          )
          if (!locations.length) return 0
          return remove
            .where(inArray(pantryItems.location, locations))
            .run().changes
        }
        case 'all':
          return remove.run().changes
      }
    },
    { behavior: 'immediate' },
  )
}

// 以克、毫升或蒜瓣为基准，合并时保留原库存单位。
export function pantryMeasure(
  ingredient: string,
  unit: string | null,
): [string, number] {
  const value = unit?.trim().toLowerCase() ?? ''
  if (ingredient === '大蒜' && value === '头') return ['瓣', clovesPerHead]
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

/** 在同一个写事务内读取并更新家庭库存，避免并发入库覆盖数量。 */
export function upsertPantryBatch(
  items: PantryInput[],
  userId: string,
  today = todayLocal(getSettings().timezone),
) {
  return db.transaction(
    (tx) => {
      const byName = new Map<string, PantryItem[]>()
      for (const item of tx.select().from(pantryItems).all()) {
        const key = canonicalIngredient(item.name)
        const rows = byName.get(key) ?? []
        rows.push(item)
        byName.set(key, rows)
      }
      const saved = new Map<string, PantryItem>()
      let added = 0
      for (const input of items) {
        const key = canonicalIngredient(input.name)
        const rows = byName.get(key) ?? []
        const active = rows.filter(
          (item) =>
            item.quantity !== 0 && (!item.expiresOn || item.expiresOn >= today),
        )
        const [base, factor] = pantryMeasure(key, input.unit)
        // 优先累加可换算的库存，其次补齐未知数量或复活已用完的条目。
        const current =
          active.find((item) => pantryMeasure(key, item.unit)[0] === base) ??
          active.find(
            (item) => input.quantity === null || item.quantity === null,
          ) ??
          rows.find((item) => item.quantity === 0) ??
          // 保留快录同名但单位不兼容时只更新日期的既有行为。
          active.find(
            (item) => item.name.toLowerCase() === input.name.toLowerCase(),
          )
        let row: PantryItem
        if (current) {
          const [target, divisor] = pantryMeasure(key, current.unit)
          const incoming =
            current.quantity !== null &&
            current.quantity !== 0 &&
            input.quantity !== null &&
            target === base
              ? {
                  ...input,
                  quantity: (input.quantity * factor) / divisor,
                  unit: current.unit,
                }
              : input
          const { quantity, unit, location, expiresOn, note } =
            mergePantryInput(current, incoming)
          row = tx
            .update(pantryItems)
            .set({
              quantity,
              unit,
              location,
              expiresOn,
              note,
              updatedAt: nowSec(),
            })
            .where(eq(pantryItems.id, current.id))
            .returning()
            .get()
        } else {
          row = tx
            .insert(pantryItems)
            .values({ ...input, createdBy: userId })
            .returning()
            .get()
          added++
        }
        if (current) rows[rows.indexOf(current)] = row
        else rows.push(row)
        byName.set(key, rows)
        saved.set(row.id, row)
      }
      return { added, updated: saved.size - added, items: [...saved.values()] }
    },
    { behavior: 'immediate' },
  )
}

export function restockIfEmpty(id: string, today: string): boolean {
  return db.transaction(
    (tx) => {
      const item = tx
        .select()
        .from(pantryItems)
        .where(eq(pantryItems.id, id))
        .get()
      if (!item) return false
      if (item.quantity === 0) {
        tx.update(pantryItems)
          .set({
            quantity: item.unit ? 1 : null,
            expiresOn:
              item.expiresOn && item.expiresOn < today ? null : item.expiresOn,
            updatedAt: nowSec(),
          })
          .where(eq(pantryItems.id, id))
          .run()
      }
      return true
    },
    { behavior: 'immediate' },
  )
}
