import 'server-only'
import { mkdirSync } from 'node:fs'
import type Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { DATA_DIR, DB_PATH } from '@/lib/env'
import * as schema from './schema'
import { openDatabase } from './open'

// 单例：避免开发热重载下重复打开数据库连接
const globalForDb = globalThis as unknown as {
  __sqlite?: Database.Database
}

function createConnection() {
  mkdirSync(DATA_DIR, { recursive: true })
  return openDatabase(DB_PATH)
}

const sqlite = globalForDb.__sqlite ?? createConnection()
if (!globalForDb.__sqlite) {
  globalForDb.__sqlite = sqlite
  const close = () => {
    if (!sqlite.open) return
    try {
      const [result] = sqlite.pragma('wal_checkpoint(TRUNCATE)') as {
        busy: number
      }[]
      if (result.busy) console.warn('[sqlite] WAL 检查点仍被占用')
    } catch (error) {
      console.error('[sqlite] WAL 检查点失败', error)
    } finally {
      try {
        sqlite.close()
      } catch (error) {
        console.error('[sqlite] 关闭失败', error)
      }
    }
  }
  // 优先于 Next 的退出处理器刷盘；独立脚本没有其他监听器时自行退出。
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.prependOnceListener(signal, () => {
      close()
      if (!process.listenerCount(signal)) process.exit(0)
    })
  }
}

export const db = drizzle(sqlite, { schema })
export { schema }
