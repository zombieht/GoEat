'use server'
import { and, eq, ne } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { db } from '@/lib/db/client'
import { requireUser } from '@/lib/auth/user'
import { meals, shoppingItems } from '@/lib/db/schema'
import { getSettings } from '@/lib/settings'

const command = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('add'),
    label: z.string().trim().min(1).max(80),
  }),
  z.object({
    action: z.enum(['open', 'checked', 'hidden']),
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
  if (item.action === 'add') {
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
      if (item.action === 'hidden') db.delete(shoppingItems).where(where).run()
      else
        db.update(shoppingItems).set({ state: item.action }).where(where).run()
    } else if (item.action === 'open') {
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
