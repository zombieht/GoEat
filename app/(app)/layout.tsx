import { requireUser } from '@/lib/auth/user'
import { TabMemory } from '@/components/tab-memory'
import { BottomNav } from '@/components/bottom-nav'

export const dynamic = 'force-dynamic'

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const me = await requireUser()
  return (
    <TabMemory key={me.id}>
      <BottomNav name={me.name} avatar={me.avatarPath} />
      <main className="kitchen-content">{children}</main>
    </TabMemory>
  )
}
