import { isSameOriginRequest } from '@/lib/net/same-origin'
import { getCurrentUser } from '@/lib/auth/user'
import { db } from '@/lib/db/client'
import { adjustQuantities, validAdjustments } from '@/lib/pantry-batch'
import { getPantryItem, updatePantryItem } from '@/lib/services/pantry'
import { pageRevision } from '@/lib/sync-server'

export async function POST(req: Request) {
  if (!(await getCurrentUser())) return new Response(null, { status: 401 })
  if (
    req.headers.get('x-goeat') !== 'pantry' ||
    !isSameOriginRequest(req) ||
    req.headers.get('content-type') !== 'application/json'
  )
    return new Response(null, { status: 403 })
  const changes = await req.json().catch(() => null)
  if (!validAdjustments(changes)) return new Response(null, { status: 400 })

  const result = db.transaction(
    () => {
      const before = pageRevision('pantry')
      const quantities = adjustQuantities(
        changes,
        (id) => getPantryItem(id)?.quantity ?? NaN,
      )
      if ([...quantities.values()].some(Number.isNaN)) return null
      for (const [id, quantity] of quantities)
        updatePantryItem(id, { quantity })
      return {
        before,
        version: pageRevision('pantry'),
        quantities: [...quantities],
      }
    },
    { behavior: 'immediate' },
  )
  return result ? Response.json(result) : new Response(null, { status: 409 })
}
