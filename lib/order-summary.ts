import 'server-only'
import { and, eq, gte, ne } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { meals as mealsTable, orders as ordersTable } from '@/lib/db/schema'
import type { MealDetail } from '@/lib/meals'
import type { TFn } from '@/lib/i18n/server'
import { nowSec, todayLocal } from '@/lib/time'
import { listPantry } from '@/lib/services/pantry'
import { pantryMatches } from '@/lib/recommend/rules'
import { fmtQuantity } from '@/lib/pantry'

const RECENT_DAYS = 4

export function orderSummary(
  { meal, orders }: MealDetail,
  userId: string,
  tz: string,
  t: TFn,
  version: string,
) {
  const { id } = meal
  const orderingOpen =
    meal.status === 'ordering' && nowSec() < meal.orderDeadline
  const mine = Object.fromEntries(
    orders
      .filter((o) => o.userId === userId)
      .map((o) => [o.dishId, o.quantity]),
  )
  const recentDishIds = orderingOpen
    ? db
        .selectDistinct({ id: ordersTable.dishId })
        .from(ordersTable)
        .innerJoin(mealsTable, eq(ordersTable.mealId, mealsTable.id))
        .where(
          and(
            ne(mealsTable.id, id),
            ne(mealsTable.status, 'cancelled'),
            gte(mealsTable.diningTime, nowSec() - RECENT_DAYS * 86400),
          ),
        )
        .all()
        .map((r) => r.id)
    : []

  // 按菜聚合「谁点了 / 共几份」
  type Group = {
    dishId: string
    name: string
    image: string | null
    tags: string[] | null
    description: string | null
    instructions: string | null
    total: number
    people: { id: string; name: string; qty: number }[]
  }
  const byDish = new Map<string, Group>()
  for (const o of orders) {
    let g = byDish.get(o.dishId)
    if (!g) {
      g = {
        dishId: o.dishId,
        name: o.dishName,
        image: o.dishImage,
        tags: o.dishTags,
        description: o.dishDescription,
        instructions: o.dishInstructions,
        total: 0,
        people: [],
      }
      byDish.set(o.dishId, g)
    }
    g.total += o.quantity
    g.people.push({ id: o.userId, name: o.userName, qty: o.quantity })
  }
  const dishGroups = [...byDish.values()].sort((a, b) => b.total - a.total)
  const participantCount = new Set(orders.map((o) => o.userId)).size
  const servings = dishGroups.reduce((s, g) => s + g.total, 0)

  const pantry = dishGroups.length > 0 ? listPantry() : []
  const today = todayLocal(tz)

  const sep = t('common.listSep')
  const whoText = (g: Group) =>
    g.people.map((p) => (p.qty > 1 ? `${p.name} ×${p.qty}` : p.name)).join(sep)

  // 菜单以外的状态变化需要重新渲染服务端的权限按钮和饭局信息。
  const context = JSON.stringify([
    userId,
    meal,
    orderingOpen,
    version.split('.').slice(1),
  ])
  return {
    version,
    context,
    mine,
    recentDishIds,
    participantCount,
    servings,
    groups: dishGroups.map((g) => ({
      dishId: g.dishId,
      name: g.name,
      image: g.image,
      tags: g.tags,
      description: g.description,
      hasInstructions: Boolean(g.instructions),
      total: g.total,
      who: whoText(g),
      pantry: pantryMatches(
        {
          id: g.dishId,
          name: g.name,
          description: g.description,
          instructions: g.instructions,
          tags: g.tags,
        },
        pantry,
        today,
      ).map((h) => {
        const qty = fmtQuantity(h.item.quantity ?? null, h.item.unit ?? null)
        return qty ? `${h.item.name} ${qty}` : h.item.name
      }),
    })),
  }
}
export type OrderSummary = ReturnType<typeof orderSummary>
