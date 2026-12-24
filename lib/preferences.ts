import 'server-only'
import { and, desc, eq, count, max } from 'drizzle-orm'
import { db } from './db/client'
import { favorites, dishes, orders, meals } from './db/schema'

export function dishPreferences(userId: string) {
  const saved = db
    .select({ id: favorites.dishId })
    .from(favorites)
    .where(eq(favorites.userId, userId))
    .all()
  // A large portion still counts as one meal. Break ties by recency.
  const frequent = db
    .select({ id: orders.dishId })
    .from(orders)
    .innerJoin(meals, eq(orders.mealId, meals.id))
    .innerJoin(dishes, eq(orders.dishId, dishes.id))
    .where(
      and(
        eq(orders.userId, userId),
        eq(meals.status, 'done'),
        eq(dishes.status, 'active'),
      ),
    )
    .groupBy(orders.dishId)
    .orderBy(desc(count()), desc(max(meals.diningTime)), orders.dishId)
    .limit(12)
    .all()
  return {
    asOf: Date.now(),
    saved: saved.map((r) => r.id),
    frequent: frequent.map((r) => r.id),
  }
}
