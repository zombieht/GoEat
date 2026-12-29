import { sql } from 'drizzle-orm'
import { APP_VERSION } from '@/lib/version'

export const dynamic = 'force-dynamic'

const headers = { 'Cache-Control': 'no-store' }

export async function GET() {
  try {
    // 首次导入会打开数据库，连接失败也应返回相同的不可用响应。
    const { db } = await import('@/lib/db/client')
    db.get(sql`SELECT 1`)
    return Response.json({ ok: true, version: APP_VERSION }, { headers })
  } catch {
    return Response.json({ ok: false }, { status: 503, headers })
  }
}
