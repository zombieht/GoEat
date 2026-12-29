import 'server-only'
import { asc, eq } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { pantryItems, type PantryItem } from '@/lib/db/schema'
import { mergePantryInput } from '@/lib/pantry-quick'
import type { PantryInput } from '@/lib/pantry'
import { nowSec } from '@/lib/time'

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

/** 在同一个写事务内读取并更新家庭库存，避免并发入库覆盖数量。 */
export function upsertPantryBatch(items: PantryInput[], userId: string) {
  return db.transaction(
    (tx) => {
      const byName = new Map<string, PantryItem>()
      for (const item of tx.select().from(pantryItems).all()) {
        const key = item.name.trim().toLowerCase()
        if (!byName.has(key) || byName.get(key)?.quantity === 0)
          byName.set(key, item)
      }
      const saved = new Map<string, PantryItem>()
      let added = 0
      for (const input of items) {
        const key = input.name.trim().toLowerCase()
        const current = byName.get(key)
        let row: PantryItem
        if (current) {
          const { quantity, unit, location, expiresOn, note } =
            mergePantryInput(current, input)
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
        byName.set(key, row)
        saved.set(key, row)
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
