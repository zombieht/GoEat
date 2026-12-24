type Selection = { dishId: string; userId: string; userName: string }

/** 同一饭局每道菜只做一次。点菜记录按成员唯一，人数只影响排序。 */
export function groupOrders<T extends Selection>(orders: readonly T[]) {
  const groups = new Map<
    string,
    { dish: T; people: { userId: string; userName: string }[] }
  >()
  for (const order of orders) {
    let group = groups.get(order.dishId)
    if (!group) {
      group = { dish: order, people: [] }
      groups.set(order.dishId, group)
    }
    group.people.push({ userId: order.userId, userName: order.userName })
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
