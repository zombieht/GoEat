import 'server-only'

/**
 * 登录与家庭加入码防爆破（进程内存，单实例使用）。
 * 连续输错 5 次后开始冷却，冷却时间指数增长（30s → 1m → 2m … 封顶 15 分钟）。
 * 按账号而非 IP 计数，避免依赖反代传来的地址。
 */
const FREE_ATTEMPTS = 5
const BASE_LOCK_SEC = 30
const MAX_LOCK_SEC = 15 * 60
const MAX_ENTRIES = 1000

// 加入码使用全局独立键，避免同名账号登录时清空其计数。
export const JOIN_CODE_KEY = Symbol.for('goeat.join-code')
type Key = string | typeof JOIN_CODE_KEY
type Entry = { fails: number; lockedUntil: number }

const g = globalThis as unknown as { __goeatLoginRL?: Map<Key, Entry> }
const store = (g.__goeatLoginRL ??= new Map<Key, Entry>())

const key = (name: Key) =>
  typeof name === 'string' ? name.trim().toLowerCase() : name

/** 还需等待的秒数；0 表示可以尝试 */
export function loginRetryAfter(name: Key): number {
  const e = store.get(key(name))
  if (!e) return 0
  const left = Math.ceil((e.lockedUntil - Date.now()) / 1000)
  return left > 0 ? left : 0
}

export function recordLoginFailure(name: Key): void {
  const k = key(name)
  const now = Date.now()
  const e = store.get(k) ?? { fails: 0, lockedUntil: 0 }
  e.fails += 1
  if (e.fails >= FREE_ATTEMPTS) {
    const lock = Math.min(
      BASE_LOCK_SEC * 2 ** (e.fails - FREE_ATTEMPTS),
      MAX_LOCK_SEC,
    )
    e.lockedUntil = now + lock * 1000
  }
  store.delete(k)
  store.set(k, e)
  if (store.size <= MAX_ENTRIES) return

  // 优先清理已过冷却期的账号，其次按最近失败时间淘汰未锁定账号。
  // 全部仍在冷却时允许临时超限，绝不提前解锁。
  for (const [id, entry] of store) {
    if (
      id !== JOIN_CODE_KEY &&
      entry.lockedUntil > 0 &&
      entry.lockedUntil <= now
    )
      store.delete(id)
    if (store.size <= MAX_ENTRIES) return
  }
  for (const [id, entry] of store) {
    if (id !== k && id !== JOIN_CODE_KEY && entry.lockedUntil === 0)
      store.delete(id)
    if (store.size <= MAX_ENTRIES) return
  }
}

export function clearLoginFailures(name: Key): void {
  store.delete(key(name))
}
