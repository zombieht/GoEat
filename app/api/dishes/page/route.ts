import { isSameOriginRequest } from '@/lib/net/same-origin'
import { z } from 'zod'
import { getCurrentUser } from '@/lib/auth/user'
import { db } from '@/lib/db/client'
import { readPage } from '@/lib/catalog-page'
import { pageRevision } from '@/lib/sync-server'

const request = z.object({
  version: z.string().max(64),
  offset: z.number().int().nonnegative(),
  query: z.string().max(256).optional(),
  tag: z.string().max(128).optional(),
  ids: z.array(z.string().max(128)).max(10000).optional(),
  ranked: z.boolean().optional(),
  archived: z.boolean().optional(),
})
export async function POST(req: Request) {
  if (!(await getCurrentUser())) return new Response(null, { status: 401 })
  const contentType = req.headers.get('content-type')?.toLowerCase() ?? ''
  if (
    !contentType.startsWith('application/json') ||
    !isSameOriginRequest(req)
  )
    return new Response(null, { status: 403 })
  const input = request.safeParse(await req.json().catch(() => null))
  if (!input.success) return new Response(null, { status: 400 })
  const { version, offset, ...filter } = input.data
  const result = db.transaction(() =>
    pageRevision('dishes') === version
      ? readPage(db.$client, filter, offset)
      : null,
  )
  if (!result) return new Response(null, { status: 409 })
  return Response.json(result, {
    headers: { 'Cache-Control': 'private, no-store' },
  })
}
