import { getCurrentUser } from '@/lib/auth/user'
import { dependencies, revision, type View } from '@/lib/sync'
import { pageRevision, subscribe } from '@/lib/sync-server'

export const dynamic = 'force-dynamic'

const MAX_PER_USER = 12
const MAX_CONNECTIONS = 200
const connections = new Map<string, number>()
let totalConnections = 0

export async function GET(req: Request) {
  const user = await getCurrentUser()
  if (!user) return new Response(null, { status: 401 })
  const view = new URL(req.url).searchParams.get('view')
  if (!view || !Object.hasOwn(dependencies, view))
    return new Response(null, { status: 400 })
  const scope = view as View
  const headers = { 'Cache-Control': 'private, no-store, no-transform' }
  if (!req.headers.get('accept')?.includes('text/event-stream')) {
    return new Response(pageRevision(scope), { headers })
  }

  const count = connections.get(user.id) ?? 0
  if (count >= MAX_PER_USER || totalConnections >= MAX_CONNECTIONS)
    return new Response(null, {
      status: 429,
      headers: { ...headers, 'Retry-After': '15' },
    })

  let last = pageRevision(scope)
  const encoder = new TextEncoder()
  let dispose: () => void
  const stream = new ReadableStream({
    start(controller) {
      const start = Date.now()
      let sent = start
      let closed = false
      const close = () => {
        if (closed) return
        dispose()
        try {
          controller.close()
        } catch {
          // 客户端可能已取消读取。
        }
      }
      const send = (message: string) => {
        if (closed) return
        try {
          controller.enqueue(encoder.encode(message + '\n\n'))
          sent = Date.now()
        } catch {
          close()
        }
      }
      const unsubscribe = subscribe((clock) => {
        if (closed) return
        // 定期重连，重新校验登录状态。
        if (!clock || Date.now() - start > 300000) return close()
        const next = revision(scope, clock)
        if (next !== last || Date.now() - sent > 15000) {
          last = next
          send('data: ' + last)
        }
      })
      connections.set(user.id, count + 1)
      totalConnections++
      dispose = () => {
        if (closed) return
        closed = true
        unsubscribe()
        req.signal.removeEventListener('abort', close)
        totalConnections--
        const remaining = (connections.get(user.id) ?? 1) - 1
        if (remaining) connections.set(user.id, remaining)
        else connections.delete(user.id)
      }
      if (req.signal.aborted) return close()
      req.signal.addEventListener('abort', close, { once: true })
      send('data: ' + last)
    },
    cancel() {
      dispose()
    },
  })
  return new Response(stream, {
    headers: {
      ...headers,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'X-Accel-Buffering': 'no',
      'Content-Encoding': 'identity',
    },
  })
}
