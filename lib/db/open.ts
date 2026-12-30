import Database from 'better-sqlite3'
import { dishSearchText } from '../dish-search'
import { ingredients } from '../shopping'

function sleepSync(ms: number) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/**
 * 打开 SQLite 并切到 WAL。
 *
 * next build 会开十几个 worker 同时打开同一个新库；切换 WAL 需要独占锁，
 * 而 SQLite 在可能死锁的锁升级上不走 busy handler、直接返回 SQLITE_BUSY，
 * 所以这里遇 BUSY 自行重试（Docker 构建里尤其容易撞上）。
 */
export function openDatabase(path: string): Database.Database {
  const sqlite = new Database(path, { timeout: 5000 })
  for (let attempt = 0; ; attempt++) {
    try {
      sqlite.pragma('journal_mode = WAL')
      break
    } catch (error) {
      if (
        (error as { code?: string }).code !== 'SQLITE_BUSY' ||
        attempt >= 50
      ) {
        sqlite.close()
        throw error
      }
      sleepSync(50 + Math.floor(Math.random() * 100))
    }
  }
  sqlite.pragma('foreign_keys = ON')
  sqlite.pragma('temp_store = MEMORY')
  // SQLite 的内置 lower 仅处理 ASCII，保持开放接口原有的 Unicode 搜索语义。
  sqlite.function('goeat_lower', { deterministic: true }, (value: string) =>
    value.toLowerCase(),
  )
  // 只缓存当前连接最近解析的食材，避免分页计数和取数反复解析同一份菜谱。
  const ingredientCache = new Map<string, string>()
  sqlite.function('goeat_search_text', { deterministic: true }, dishSearchText)
  sqlite.function(
    'goeat_ingredients',
    { deterministic: true },
    (text: string) => {
      const cached = ingredientCache.get(text)
      if (cached !== undefined) return cached
      const names = ingredients(text)
        .map((item) => item.name)
        .join(' ')
      if (text.length <= 8192) {
        if (ingredientCache.size >= 512) {
          ingredientCache.delete(ingredientCache.keys().next().value!)
        }
        ingredientCache.set(text, names)
      }
      return names
    },
  )
  return sqlite
}
