import { isSameOriginRequest } from '@/lib/net/same-origin'
import { getCurrentUser } from '@/lib/auth/user'
import { buildBackupArchive, leasedExport } from '@/lib/backup'
import { getSettings } from '@/lib/settings'
import { todayLocal } from '@/lib/time'

export const dynamic = 'force-dynamic'

/** 管理员在线一键导出完整家庭备份（SQLite 快照 + uploads 图片，不含密钥文件） */
export async function GET(req: Request) {
  if (!isSameOriginRequest(req)) {
    return new Response('forbidden', { status: 403 })
  }
  const me = await getCurrentUser()
  if (!me) return new Response('unauthorized', { status: 401 })
  if (!me.isAdmin) return new Response('forbidden', { status: 403 })

  const s = getSettings()
  const filename = `goeat-backup-${todayLocal(s.timezone)}.zip`
  const stream = leasedExport('backup', buildBackupArchive)
  if (!stream) {
    return new Response('backup in progress', {
      status: 429,
      headers: { 'Retry-After': '10', 'Cache-Control': 'no-store' },
    })
  }
  return new Response(stream, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
