import { getCurrentUser } from '@/lib/auth/user'
import { db } from '@/lib/db/client'
import { getT } from '@/lib/i18n/server'
import { getMealDetail } from '@/lib/meals'
import { validChanges } from '@/lib/order-batch'
import { orderSummary } from '@/lib/order-summary'
import { removeDishOrdersFor, setOrderQuantityFor } from '@/lib/services/meals'
import { getSettings } from '@/lib/settings'
import { pageRevision } from '@/lib/sync-server'

type Context = { params: Promise<{ id: string }> }
const headers = { 'Cache-Control': 'private, no-store' }

async function orders(req: Request, { params }: Context) {
  const me = await getCurrentUser()
  if (!me) return new Response(null, { status: 401 })
  const { id } = await params
  const t = await getT()
  const errors: Record<string, string> = {}
  if (req.method === 'POST') {
    // 仅允许同源脚本发起的 JSON 请求，拒绝跨站表单。
    if (
      req.headers.get('x-goeat') !== 'orders' ||
      req.headers.get('sec-fetch-site') === 'cross-site' ||
      req.headers.get('content-type') !== 'application/json'
    )
      return new Response(null, { status: 403 })
    const changes = await req.json().catch(() => null)
    if (!validChanges(changes)) return new Response(null, { status: 400 })
    db.transaction(() => {
      for (const { dishId, quantity, removeAll } of changes) {
        const result = removeAll
          ? removeDishOrdersFor(me, id, dishId)
          : setOrderQuantityFor(me, id, dishId, quantity)
        if (!result.ok) errors[dishId] = t('err.' + result.code)
      }
    })
  }
  const version = pageRevision('detail')
  const detail = getMealDetail(id)
  if (!detail) return new Response(null, { status: 404 })
  return Response.json(
    {
      errors,
      summary: orderSummary(detail, me.id, getSettings().timezone, t, version),
    },
    { headers },
  )
}
export { orders as GET, orders as POST }
