// A single process may serve several members. Include member and query scope
// in the key for personalized results. Versions are read before every lookup.
export function createViewCache(capacity = 16, ttl = 30000) {
  const entries = new Map<
    string,
    { version: string; expires: number; value: unknown }
  >()
  return function cached<T>(key: string, version: string, load: () => T): T {
    const hit = entries.get(key)
    if (hit && hit.version === version && hit.expires > Date.now())
      return hit.value as T
    const value = load()
    entries.delete(key)
    if (entries.size >= capacity) entries.delete(entries.keys().next().value!)
    entries.set(key, { version, expires: Date.now() + ttl, value })
    return value
  }
}

export const cachedView = createViewCache()
