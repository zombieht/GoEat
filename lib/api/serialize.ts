import 'server-only'
import { groupOrders } from '@/lib/order-groups'
import type { Dish, Meal, PantryItem, User } from '@/lib/db/schema'
import type { MealDetail } from '@/lib/meals'

const img = (p: string | null) => (p ? `/api/uploads/${p}` : null)

export function userOut(u: User) {
  return { id: u.id, name: u.name, isAdmin: u.isAdmin, avatarUrl: img(u.avatarPath) }
}

export function dishOut(d: Pick<Dish, 'id' | 'name' | 'description' | 'tags' | 'imagePath' | 'status' | 'createdAt'> & {instructions?: string | null}) {
  return {
    id: d.id,
    name: d.name,
    description: d.description,
    instructions: d.instructions,
    tags: d.tags ?? [],
    imageUrl: img(d.imagePath),
    status: d.status,
    createdAt: d.createdAt,
  }
}

export function mealOut(m: Meal) {
  return {
    id: m.id,
    title: m.title,
    mealType: m.mealType,
    date: m.date,
    diningTime: m.diningTime,
    orderDeadline: m.orderDeadline,
    status: m.status,
    cookId: m.cookId,
    isAuto: m.isAuto,
    createdAt: m.createdAt,
  }
}

export function mealDetailOut(d: MealDetail) {
  return {
    ...mealOut(d.meal),
    cook: d.cook ? { id: d.cook.id, name: d.cook.name } : null,
    dishes: groupOrders(d.orders).map(({ dish, people }) => ({
      dishId: dish.dishId,
      name: dish.dishName,
      total: 1,
      orders: people.map(({ userId, userName, note }) => ({
        userId,
        userName,
        quantity: 1,
        note: note ?? null,
      })),
    })),
    reviews: d.reviews.map((r) => ({
      userId: r.userId,
      userName: r.userName,
      rating: r.rating,
      comment: r.comment,
    })),
  }
}

export function pantryOut(p: PantryItem) {
  return {
    id: p.id,
    name: p.name,
    quantity: p.quantity,
    unit: p.unit,
    location: p.location,
    expiresOn: p.expiresOn,
    note: p.note,
    updatedAt: p.updatedAt,
  }
}
