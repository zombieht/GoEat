import { leasedExport } from '@/lib/backup'
import { isSameOriginRequest } from '@/lib/net/same-origin'
import { getCurrentUser } from '@/lib/auth/user'
import { buildMenuExport } from '@/lib/menu-transfer'
import { todayLocal } from '@/lib/time'
import { getSettings } from '@/lib/settings'

export const dynamic = 'force-dynamic'

/** 导出整个菜单（含图片）为 zip，可分享给亲友或导入另一台 GoEat */
export async function GET(req: Request) {
  if (!isSameOriginRequest(req))
    return new Response('forbidden', { status: 403 })
  const me = await getCurrentUser()
  if (!me) return new Response('unauthorized', { status: 401 })

  const s = getSettings()
  const filename = `goeat-menu-${todayLocal(s.timezone)}.zip`
  const stream = leasedExport('menu', buildMenuExport)
  if (!stream) {
    return new Response('export in progress', {
      status: 429,
      headers: { 'Retry-After': '10', 'Cache-Control': 'no-store' },
    })
  }
  return new Response(stream, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'Cache-Control': 'no-store',
    },
  })
}
