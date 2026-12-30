'use server'
import { getLocale, getT } from '@/lib/i18n/server'
import { db } from '@/lib/db/client'
import { shoppingItems } from '@/lib/db/schema'
import { and, eq, inArray } from 'drizzle-orm'
import { todayLocal } from '@/lib/time'
import { getSettings } from '@/lib/settings'
import { pageRevision } from '@/lib/sync-server'
import { z } from 'zod'
import { PANTRY_LOCATIONS } from '@/lib/pantry'
import {
  completeShoppingAndSyncPantry,
  MAX_SYNC_ITEMS,
  shoppingRowToPantryDraft,
  formatShoppingCopyText,
  isShoppingCandidate,
} from '@/lib/shopping-sync'
import { revalidatePath } from 'next/cache'
import { requireUser } from '@/lib/auth/user'
import {
  applyShoppingChange,
  getMealShopping,
  purchaseKey,
  type ShoppingCommand,
} from '@/lib/services/shopping'

export async function changeShopping(mealId: string, input: ShoppingCommand) {
  await requireUser()
  const res = applyShoppingChange(mealId, input)
  if (!res.ok) return false
  revalidatePath('/meals/' + encodeURIComponent(mealId) + '/shopping')
  return true
}

const syncInput = z.object({
  version: z.string().min(1),
  mode: z.enum(['all', 'checked']),
  items: z
    .array(
      z.object({
        key: z.string().min(1).max(150),
        location: z.enum(PANTRY_LOCATIONS),
        quantity: z.number().min(0).max(99_999).nullable().optional(),
        unit: z.string().trim().max(10).nullable().optional(),
      }),
    )
    .max(MAX_SYNC_ITEMS),
})

function shoppingPreview(mealId: string, mode: 'all' | 'checked') {
  const result = getMealShopping(mealId)
  if (!result.ok) return null
  const rows = result.value.items.filter(isShoppingCandidate)
  const candidates = rows.filter(
    (row) => !row.synced && (mode === 'all' || row.state === 'checked'),
  )
  return {
    version:
      pageRevision('shopping') + ':' + todayLocal(getSettings().timezone),
    mode,
    rows,
    checkKeys:
      mode === 'all'
        ? candidates
            .filter((row) => row.state !== 'checked')
            .map((row) => row.key)
        : [],
    drafts: candidates.map(shoppingRowToPantryDraft),
  }
}

export async function syncShoppingToPantry(
  mealId: string,
  input: z.input<typeof syncInput>,
): Promise<
  { ok: true; checked: number; synced: number } | { ok: false; error: string }
> {
  const user = await requireUser()
  const parsed = syncInput.safeParse(input)
  if (!parsed.success || !z.string().min(1).safeParse(mealId).success)
    return { ok: false, error: 'shoppingActionInvalid' }

  const { version, mode, items } = parsed.data
  const keys = items.map((item) => item.key)
  if (new Set(keys).size !== keys.length || (mode === 'checked' && !items.length))
    return { ok: false, error: 'shoppingActionInvalid' }

  let result
  try {
    // 获得写锁后重新生成草稿，名称始终取服务端数据。
    result = db.transaction(
      (tx) => {
        const current = shoppingPreview(mealId, mode)
        if (!current || current.version !== version || !current.drafts.length)
          return null
        const drafts = new Map(current.drafts.map((row) => [row.key, row]))
        if (keys.some((key) => !drafts.has(key))) return null
        const saved = completeShoppingAndSyncPantry(mealId, user.id, {
          checkKeys: current.checkKeys,
          pantryItems: items.map(({ key, location, quantity, unit }) => {
            const draft = drafts.get(key)!
            return {
              name: draft.name,
              location,
              quantity: quantity === undefined ? draft.quantity : quantity,
              unit: unit === undefined ? draft.unit : unit,
            }
          }),
        })
        // 旧版菜谱项的键包含入库前的缺口，写入时转成与库存无关的键。
        for (const row of current.rows) {
          // 仅标为已买、未选入库的旧记录也要保留进度。
          if (row.key.startsWith('manual:') || !drafts.has(row.key)) continue
          const stable = purchaseKey(row)
          if (stable !== row.key) {
            tx.update(shoppingItems)
              .set({ key: stable })
              .where(
                and(
                  eq(shoppingItems.mealId, mealId),
                  eq(shoppingItems.key, row.key),
                ),
              )
              .run()
            const index = keys.indexOf(row.key)
            if (index >= 0) keys[index] = stable
          }
        }
        if (keys.length) {
          const marked = tx
            .update(shoppingItems)
            .set({ state: 'synced' })
            .where(
              and(
                eq(shoppingItems.mealId, mealId),
                inArray(shoppingItems.key, keys),
                eq(shoppingItems.state, 'checked'),
              ),
            )
            .run()
          if (marked.changes !== keys.length) throw Error('shopping.saveFailed')
        }
        return saved
      },
      { behavior: 'immediate' },
    )
    if (!result) return { ok: false, error: 'shopping.stale' }
  } catch {
    return { ok: false, error: 'shopping.saveFailed' }
  }
  revalidatePath('/meals/' + encodeURIComponent(mealId) + '/shopping')
  revalidatePath('/pantry')
  revalidatePath('/home')
  return { ok: true, ...result }
}

export async function prepareShoppingShortcuts(
  mealId: string,
  mode: 'all' | 'checked' = 'all',
) {
  await requireUser()
  if (typeof mealId !== 'string' || !mealId) return null
  const snapshot = db.transaction(() => shoppingPreview(mealId, mode))
  if (!snapshot) return null
  const { rows, ...preview } = snapshot
  const t = await getT()
  return {
    ...preview,
    text: formatShoppingCopyText(
      rows,
      t('shopping.copyHeader'),
      (await getLocale()) === 'zh',
    ),
    limit: MAX_SYNC_ITEMS,
  }
}
