'use server'

import { and, eq } from 'drizzle-orm'
import { requireUser } from '@/lib/auth/user'
import { db } from '@/lib/db/client'
import { dishes, favorites } from '@/lib/db/schema'

export async function setFavorite(dishId: string, saved: boolean) {
  const { id: userId } = await requireUser()
  if (typeof dishId !== 'string' || typeof saved !== 'boolean') return false
  if (saved) {
    if (
      !db
        .select({ id: dishes.id })
        .from(dishes)
        .where(and(eq(dishes.id, dishId), eq(dishes.status, 'active')))
        .get()
    )
      return false
    db.insert(favorites).values({ userId, dishId }).onConflictDoNothing().run()
  } else {
    db.delete(favorites)
      .where(and(eq(favorites.userId, userId), eq(favorites.dishId, dishId)))
      .run()
  }
  return Date.now()
}
