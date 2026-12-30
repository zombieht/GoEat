type Person = { userId: string; userName: string; note?: string }
type Selection = {
  dishId: string
  userId: string
  userName: string
  note?: string | null
}

export function orderLabel(person: Person, zh = true) {
  if (!person.note) return person.userName
  return zh
    ? `${person.userName}（${person.note}）`
    : `${person.userName} (${person.note})`
}

/** 通知会在整组成员外加括号，成员备注改用冒号分隔。 */
export function notifyOrderLabel(person: Person, zh = true) {
  if (!person.note) return person.userName
  return `${person.userName}${zh ? '：' : ': '}${person.note}`
}

/** 返回切换后的草稿，追加超长时返回 null，供按钮判断是否禁用。 */
export function toggleNoteTag(note: string, tag: string, sep: string, max = 50) {
  if (note.includes(tag)) {
    return note
      .replaceAll(tag, '')
      .split(sep)
      .map((part) => part.trim())
      .filter(Boolean)
      .join(sep)
  }
  const next = [note.trim(), tag].filter(Boolean).join(sep)
  return next.length <= max ? next : null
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
