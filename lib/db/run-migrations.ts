import { migrateApiKeys } from '../llm/credentials'
import { migrateNotifyChannelUrls } from '../notify/credentials'
import { installCatalog } from './catalog'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { openDatabase } from './open'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { DATA_DIR, DB_PATH, UPLOAD_DIR } from '../env'

/**
 * 应用数据库迁移（建表 / 升级）。
 * 在服务启动时（instrumentation）以及本地 npm run db:migrate 中调用。
 * 使用独立连接，迁移完成即关闭。
 */
export function runMigrations({ allowUnavailableAi = false } = {}) {
  mkdirSync(DATA_DIR, { recursive: true })
  const sqlite = openDatabase(DB_PATH)
  const db = drizzle(sqlite)
  try {
    migrate(db, { migrationsFolder: join(process.cwd(), 'drizzle') })
    installCatalog(sqlite, UPLOAD_DIR)
    try {
      migrateApiKeys(sqlite)
      migrateNotifyChannelUrls(sqlite)
    } catch (error) {
      console.error('[llm] 请检查 LLM_ENCRYPTION_KEY 或 llm.secret，原配置已保留')
      if (!allowUnavailableAi) throw error
    }
  } finally {
    sqlite.close()
  }
  console.log('[migrate] 数据库已就绪 →', DB_PATH)
}
