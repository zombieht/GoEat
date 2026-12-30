import 'server-only'
import { groupOrders, orderLabel } from '@/lib/order-groups'
import { and, eq, gte, ne } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { meals as mealsTable, orders as ordersTable } from '@/lib/db/schema'
import type { getOrderSnapshot } from '@/lib/meals'
import type { TFn } from '@/lib/i18n/server'
import { nowSec, todayLocal } from '@/lib/time'
import { listPantry } from '@/lib/services/pantry'
import { dependencies } from '@/lib/sync'
import { cachedView } from '@/lib/view-cache'
import { preparePantry } from '@/lib/recommend/rules'
import { fmtQuantity } from '@/lib/pantry'

const RECENT_DAYS = 4

export function orderSummary(
  { meal, orders }: NonNullable<ReturnType<typeof getOrderSnapshot>>,
  userId: string,
  tz: string,
  t: TFn,
  version: string,
) {
  const { id } = meal
  const orderingOpen =
    meal.status === 'ordering' && nowSec() < meal.orderDeadline
  const mine = Object.fromEntries(
    orders.filter((o) => o.userId === userId).map((o) => [o.dishId, 1]),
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

  const dishGroups = groupOrders(orders)
  const participantCount = new Set(orders.map((o) => o.userId)).size

  const today = todayLocal(tz)
  const match =
    dishGroups.length > 0
      ? cachedView(
          'order-pantry',
          today +
            ':' +
            version.split('.')[dependencies.detail.indexOf('pantry')],
          () => preparePantry(listPantry(), today),
        )
      : null

  const sep = t('common.listSep')
  const zh = sep === '、'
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
    groups: dishGroups.map(({ dish, people }) => ({
      dishId: dish.dishId,
      name: dish.dishName,
      image: dish.dishImage,
      tags: dish.dishTags,
      description: dish.dishDescription,
      hasInstructions: Boolean(dish.dishInstructions),
      hasOthers: people.some((p) => p.userId !== userId),
      who: people.map((p) => orderLabel(p, zh)).join(sep),
      myNote: people.find((p) => p.userId === userId)?.note,
      pantry: match
        ? match({
            id: dish.dishId,
            name: dish.dishName,
            description: dish.dishDescription,
            instructions: dish.dishInstructions,
            tags: dish.dishTags,
          }).map((h) => {
            const qty = fmtQuantity(
              h.item.quantity ?? null,
              h.item.unit ?? null,
            )
            return qty ? `${h.item.name} ${qty}` : h.item.name
          })
        : [],
    })),
  }
}
export type OrderSummary = ReturnType<typeof orderSummary>
