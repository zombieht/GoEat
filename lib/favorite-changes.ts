type Change = { saved: boolean; at: number }

// A prefetched page can predate a successful toggle in another tab of the app.
// Both timestamps come from the server. Never share this store across accounts.
export function createFavoriteChanges() {
  let changes = new Map<string, Change>()
  const listeners = new Set<() => void>()
  return {
    snapshot: () => changes,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    record(id: string, saved: boolean, at: number) {
      if ((changes.get(id)?.at ?? 0) > at) return
      changes = new Map(changes).set(id, { saved, at })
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
