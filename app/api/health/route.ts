import { access, constants } from 'node:fs/promises'
import { sql } from 'drizzle-orm'
import { APP_VERSION } from '@/lib/version'

export const dynamic = 'force-dynamic'

const headers = { 'Cache-Control': 'no-store' }

export async function GET() {
  try {
    if (globalThis.__goeatMigration?.status === 'failed') {
      return Response.json({ ok: false }, { status: 503, headers })
    }
    const { DATA_DIR } = await import('@/lib/env')
    await access(DATA_DIR, constants.R_OK | constants.W_OK | constants.X_OK)
    // 首次导入会打开数据库，连接失败也应返回相同的不可用响应。
    const { db } = await import('@/lib/db/client')
    db.get(sql`SELECT 1`)
    // 只编译查询验证核心表，不扫描业务数据。
    db.get(sql`SELECT 1 FROM users, dishes, meals, orders, settings LIMIT 0`)
    return Response.json({ ok: true, version: APP_VERSION }, { headers })
  } catch {
    return Response.json({ ok: false }, { status: 503, headers })
  }
}
