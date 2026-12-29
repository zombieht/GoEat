import { getCurrentUser } from '@/lib/auth/user'
import { buildBackupArchive } from '@/lib/backup'
import { getSettings } from '@/lib/settings'
import { todayLocal } from '@/lib/time'

export const dynamic = 'force-dynamic'

const lock = globalThis as typeof globalThis & { __goeatBackupBusy?: boolean }

/** 管理员在线一键导出完整家庭备份（SQLite 快照 + uploads 图片，不含密钥文件） */
export async function GET(req: Request) {
  if (req.headers.get('sec-fetch-site') === 'cross-site') {
    return new Response('forbidden', { status: 403 })
  }
  const me = await getCurrentUser()
  if (!me) return new Response('unauthorized', { status: 401 })
  if (!me.isAdmin) return new Response('forbidden', { status: 403 })

  if (lock.__goeatBackupBusy) {
    return new Response('backup in progress', {
      status: 429,
      headers: { 'Retry-After': '10', 'Cache-Control': 'no-store' },
    })
  }
  lock.__goeatBackupBusy = true

  let stream: ReadableStream<Uint8Array>
  try {
    stream = buildBackupArchive({
      onFinished: () => {
        lock.__goeatBackupBusy = false
      },
    })
  } catch (err) {
    lock.__goeatBackupBusy = false
    throw err
  }

  const s = getSettings()
  const filename = `goeat-backup-${todayLocal(s.timezone)}.zip`
  return new Response(stream, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
