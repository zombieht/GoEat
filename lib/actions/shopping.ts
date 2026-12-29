'use server'
import { getLocale, getT } from '@/lib/i18n/server'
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
  checkKeys: z.array(z.string().min(1).max(150)),
  items: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(30),
        quantity: z.number().min(0).max(99_999).nullable(),
        unit: z.string().max(10).nullable(),
        location: z.enum(PANTRY_LOCATIONS),
      }),
    )
    .max(MAX_SYNC_ITEMS),
})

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

  let result
  try {
    result = completeShoppingAndSyncPantry(mealId, user.id, {
      checkKeys: parsed.data.checkKeys,
      pantryItems: parsed.data.items,
    })
  } catch {
    return { ok: false, error: 'shopping.saveFailed' }
  }
  revalidatePath('/meals/' + encodeURIComponent(mealId) + '/shopping')
  revalidatePath('/pantry')
  revalidatePath('/home')
  return { ok: true, ...result }
}

export async function prepareShoppingShortcuts(mealId: string) {
  await requireUser()
  if (typeof mealId !== 'string' || !mealId) return null
  const result = getMealShopping(mealId)
  if (!result.ok) return null
  const t = await getT()
  const rows = result.value.items.filter(isShoppingCandidate)
  const unchecked = rows.filter((row) => row.state !== 'checked')
  return {
    text: formatShoppingCopyText(
      rows,
      t('shopping.copyHeader'),
      (await getLocale()) === 'zh',
    ),
    checkKeys: unchecked.map((row) => row.key),
    drafts: (unchecked.length ? unchecked : rows).map(shoppingRowToPantryDraft),
    limit: MAX_SYNC_ITEMS,
  }
}
