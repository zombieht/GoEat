type Change = { saved: boolean; at: number }

// A prefetched page can predate a successful toggle in another tab of the app.
// Both timestamps come from the server. Never share this store across accounts.
export function createFavoriteChanges() {
  let changes = new Map<string, Change>()
  const listeners = new Set<() => void>()
  const itemListeners = new Map<string, Set<() => void>>()
  return {
    snapshot: () => changes,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    /** 按菜品 ID 定向订阅，仅在该菜品收藏态变更时触发通知 */
    subscribeId(id: string, listener: () => void) {
      let bucket = itemListeners.get(id)
      if (!bucket) {
        bucket = new Set()
        itemListeners.set(id, bucket)
      }
      bucket.add(listener)
      return () => {
        bucket.delete(listener)
        if (bucket.size === 0) itemListeners.delete(id)
      }
    },
    isSaved(id: string, initialSaved: boolean, asOf: number) {
      const change = changes.get(id)
      if (change && change.at >= asOf) return change.saved
      return initialSaved
    },
    record(id: string, saved: boolean, at: number) {
      if ((changes.get(id)?.at ?? 0) > at) return
      changes = new Map(changes).set(id, { saved, at })
      const targeted = itemListeners.get(id)
      if (targeted) {
        for (const listener of targeted) listener()
      }
      for (const listener of listeners) listener()
    },
  }
}

export function resolveFavorites(
  saved: string[],
  asOf: number,
  changes: ReadonlyMap<string, Change>,
) {
  const result = new Set(saved)
  for (const [id, change] of changes) {
    if (change.at < asOf) continue
    if (change.saved) result.add(id)
    else result.delete(id)
  }
  return result
}
