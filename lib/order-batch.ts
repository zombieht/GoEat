export const MAX_BATCH = 50
export type QuantityChange =
  | { dishId: string; quantity: 0 | 1; removeAll?: never }
  | { dishId: string; quantity: 0; removeAll: true }

export function isOrderQuantity(value: unknown): value is 0 | 1 {
  return value === 0 || value === 1
}

export function validChanges(value: unknown): value is QuantityChange[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= MAX_BATCH &&
    value.every(
      (item) =>
        item &&
        typeof item.dishId === 'string' &&
        item.dishId.length > 0 &&
        item.dishId.length <= 128 &&
        isOrderQuantity(item.quantity) &&
        (item.removeAll === undefined ||
          (item.removeAll === true && item.quantity === 0)),
    )
  )
}

// 只在同一饭局的版本范围内比较。迟到的同步响应不能覆盖较新的点菜结果。
export function newerOrders<T extends { context: string; version: string }>(
  base: T,
  candidate: T | null,
): T {
  return candidate &&
    candidate.context === base.context &&
    Number(candidate.version.split('.')[0]) > Number(base.version.split('.')[0])
    ? candidate
    : base
}

export function createOrderBatch(
  send: (changes: QuantityChange[]) => Promise<void | boolean>,
) {
  const pending = new Map<string, QuantityChange>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let running: Promise<boolean> | undefined
  let started = 0
  async function drain() {
    let ok = true
    while (pending.size) {
      const changes = Array.from(pending.values()).slice(0, MAX_BATCH)
      for (const { dishId } of changes) pending.delete(dishId)
      if ((await send(changes)) === false) ok = false
    }
    return ok
  }
  function flush() {
    clearTimeout(timer)
    if (!running && pending.size) {
      running = drain().finally(() => {
        running = undefined
        if (pending.size) void flush()
      })
    }
    return running ?? Promise.resolve(true)
  }
  function set(dishId: string, quantity: 0 | 1, immediate = false) {
    if (!pending.size) started = Date.now()
    pending.set(dishId, { dishId, quantity })
    clearTimeout(timer)
    if (immediate || pending.size >= MAX_BATCH) void flush()
    else timer = setTimeout(flush, Math.min(200, 800 - (Date.now() - started)))
  }
  function removeAll(dishId: string) {
    pending.set(dishId, { dishId, quantity: 0, removeAll: true })
    return flush()
  }
  return { set, removeAll, flush, has: (id: string) => pending.has(id) }
}
