import { getCurrentUser } from '@/lib/auth/user'
import { updateStatus } from '@/lib/update'

export async function GET() {
  const user = await getCurrentUser()
  if (!user?.isAdmin) return new Response(null, { status: 403 })
  try {
    const { busy, digests } = await updateStatus()
    return Response.json(
      { busy, digests },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch {
    return new Response(null, { status: 503 })
  }
}
