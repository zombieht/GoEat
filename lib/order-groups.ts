type Person = { userId: string; userName: string; note?: string }
type Selection = {
  dishId: string
  userId: string
  userName: string
  note?: string | null
}

export function orderLabel(person: Person) {
  return person.note ? `${person.userName}（${person.note}）` : person.userName
}

/** 同一饭局每道菜只做一次。点菜记录按成员唯一，人数只影响排序。 */
export function groupOrders<T extends Selection>(orders: readonly T[]) {
  const groups = new Map<string, { dish: T; people: Person[] }>()
  for (const order of orders) {
    let group = groups.get(order.dishId)
    if (!group) {
      group = { dish: order, people: [] }
      groups.set(order.dishId, group)
    }
    group.people.push({
      userId: order.userId,
      userName: order.userName,
      ...(order.note ? { note: order.note } : {}),
    })
  }
  return [...groups.values()].sort((a, b) => b.people.length - a.people.length)
}

/** 创建饭局本身不授予删除其他成员点菜记录的权限。 */
export function canRemoveDishForAll(
  user: { id: string; isAdmin: boolean },
  cookId: string | null,
): boolean {
  return user.isAdmin || user.id === cookId
}
