export type Adjustment = { id: string; delta: -1 | 1 }
const MAX_BATCH = 50

export function validAdjustments(value: unknown): value is Adjustment[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= MAX_BATCH &&
    value.every(
      (change) =>
        typeof change?.id === 'string' &&
        change.id.length > 0 &&
        change.id.length <= 128 &&
        (change.delta === 1 || change.delta === -1),
    )
  )
}

// 每一步都要截断。例如 0.5 先减后加应为 1，不能直接抵消。
export function adjustQuantities(
  changes: Adjustment[],
  initial: (id: string) => number,
) {
  const result = new Map<string, number>()
  for (const { id, delta } of changes) {
    const current = result.get(id) ?? initial(id)
    result.set(
      id,
      Math.max(0, Math.min(99_999, Math.round((current + delta) * 100) / 100)),
    )
  }
  return result
}

export function createPantryBatch(
  send: (changes: Adjustment[]) => Promise<void>,
) {
  const pending: Adjustment[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  let running: Promise<void> | undefined

  async function drain() {
    while (pending.length) await send(pending.splice(0, MAX_BATCH))
  }

  function flush(): Promise<void> {
    clearTimeout(timer)
    if (!running && pending.length) {
      running = drain().finally(() => {
        running = undefined
        if (pending.length) return flush()
      })
    }
    return running ?? Promise.resolve()
  }

  function push(change: Adjustment) {
    pending.push(change)
    if (pending.length === 1) timer = setTimeout(flush, 250)
    if (pending.length >= MAX_BATCH) void flush()
  }
  return { push, flush }
}
