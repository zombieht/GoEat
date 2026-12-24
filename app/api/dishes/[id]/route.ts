import { eq } from 'drizzle-orm'
import { getCurrentUser } from '@/lib/auth/user'
import { db } from '@/lib/db/client'
import { dishes } from '@/lib/db/schema'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!(await getCurrentUser())) return new Response(null, { status: 401 })
  const { id } = await params
  const dish = db.select().from(dishes).where(eq(dishes.id, id)).get()
  if (!dish) return new Response(null, { status: 404 })
  return Response.json(dish, {
    headers: { 'Cache-Control': 'private, no-store' },
  })
}
