import { getCurrentUser } from '@/lib/auth/user'
import { dependencies, revision, type View } from '@/lib/sync'
import { pageRevision, subscribe } from '@/lib/sync-server'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  if (!(await getCurrentUser())) return new Response(null, { status: 401 })
  const view = new URL(req.url).searchParams.get('view')
  if (!view || !Object.hasOwn(dependencies, view))
    return new Response(null, { status: 400 })
  const scope = view as View
  const headers = { 'Cache-Control': 'private, no-store, no-transform' }
  let last = pageRevision(scope)
  if (!req.headers.get('accept')?.includes('text/event-stream')) {
    return new Response(last, { headers })
  }

  const encoder = new TextEncoder()
  let dispose: () => void
  const stream = new ReadableStream({
    start(controller) {
      const start = Date.now()
      let sent = start
      const send = (message: string) => {
        controller.enqueue(encoder.encode(message + '\n\n'))
        sent = Date.now()
      }
      const close = () => {
        dispose()
        controller.close()
      }
      const unsubscribe = subscribe((clock) => {
        // 定期重连，重新校验登录状态。
        if (!clock || Date.now() - start > 300000) return close()
        const next = revision(scope, clock)
        if (next !== last || Date.now() - sent > 15000) {
          last = next
          send('data: ' + last)
        }
      })
      dispose = () => {
        unsubscribe()
        req.signal.removeEventListener('abort', close)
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
