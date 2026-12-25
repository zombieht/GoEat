import type { Dish } from '@/lib/db/schema'

const DEFAULT_LIMIT = 30

/**
 * 会话级菜谱详情 LRU 缓存：
 * - 限制最多保留最近查看的 30 道菜，防止长会话内存膨胀；
 * - 菜品库版本号变更时自动失效旧缓存与在途请求；
 * - 合并同一菜品的并发请求，避免重复拉取。
 */
export function createDishDetailCache(limit = DEFAULT_LIMIT) {
  let activeVersion = ''
  const entries = new Map<string, Dish>()
  const inflight = new Map<string, Promise<Dish>>()

  function syncVersion(version: string) {
    if (!version || version === activeVersion) return
    activeVersion = version
    entries.clear()
    inflight.clear()
  }

  function get(id: string, version: string): Dish | undefined {
    syncVersion(version)
    const hit = entries.get(id)
    if (!hit) return undefined
    entries.delete(id)
    entries.set(id, hit)
    return hit
  }

  function set(id: string, version: string, dish: Dish) {
    syncVersion(version)
    entries.delete(id)
    if (entries.size >= limit) {
      const oldest = entries.keys().next().value
      if (oldest !== undefined) entries.delete(oldest)
    }
    entries.set(id, dish)
  }

  function load(
    id: string,
    version: string,
    fetcher: () => Promise<Dish>,
  ): Promise<Dish> {
    syncVersion(version)
    const cached = get(id, version)
    if (cached) return Promise.resolve(cached)
    const existing = inflight.get(id)
    if (existing) return existing
    const capturedVersion = activeVersion
    const request = fetcher()
      .then((dish) => {
        // clear 或版本回退后，即使版本号相同，旧请求也已失效。
        if (activeVersion === capturedVersion && inflight.get(id) === request) {
          set(id, capturedVersion, dish)
        }
        return dish
      })
      .finally(() => {
        if (inflight.get(id) === request) inflight.delete(id)
      })
    inflight.set(id, request)
    return request
  }

  function clear() {
    entries.clear()
    inflight.clear()
  }

  return { get, set, load, clear }
}
