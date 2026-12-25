'use server'
import { and, eq, ne, sql } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { db } from '@/lib/db/client'
import { requireUser } from '@/lib/auth/user'
import { meals, settings, shoppingItems, syncClock } from '@/lib/db/schema'
import { stapleKey } from '@/lib/shopping-rules'
import { getSettings } from '@/lib/settings'

const command = z.discriminatedUnion('action', [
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

export async function changeShopping(
  mealId: string,
  input: z.input<typeof command>,
) {
  await requireUser()
  const parsed = command.safeParse(input)
  if (
    typeof mealId !== 'string' ||
    !parsed.success ||
    !getSettings().shoppingEnabled
  )
    return false
  if (
    !db
      .select({ id: meals.id })
      .from(meals)
      .where(and(eq(meals.id, mealId), ne(meals.status, 'cancelled')))
      .get()
  )
    return false
  const item = parsed.data
  if (item.action === 'staple') {
    // 每种食材独立写入，避免家人同时操作覆盖彼此的偏好。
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
  } else if (item.action === 'add') {
    db.insert(shoppingItems)
      .values({
        mealId,
        key: 'manual:' + crypto.randomUUID(),
        label: item.label,
      })
      .run()
  } else {
    const where = and(
      eq(shoppingItems.mealId, mealId),
      eq(shoppingItems.key, item.key),
    )
    if (item.key.startsWith('manual:')) {
      if (item.action === 'auto') return false
      if (item.action === 'hidden') db.delete(shoppingItems).where(where).run()
      else
        db.update(shoppingItems).set({ state: item.action }).where(where).run()
    } else if (item.action === 'auto') {
      db.delete(shoppingItems).where(where).run()
    } else {
      db.insert(shoppingItems)
        .values({ mealId, key: item.key, state: item.action })
        .onConflictDoUpdate({
          target: [shoppingItems.mealId, shoppingItems.key],
          set: { state: item.action },
        })
        .run()
    }
  }
  revalidatePath('/meals/' + encodeURIComponent(mealId) + '/shopping')
  return true
}
