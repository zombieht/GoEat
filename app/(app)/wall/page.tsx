import { RestoreTab } from '@/components/tab-memory'
import { cachedView } from '@/lib/view-cache'
import { LiveSync } from '@/components/live-sync'
import { pageRevision } from '@/lib/sync-server'
import { requireUser } from '@/lib/auth/user'
import { getContributions } from '@/lib/contributions'
import { getSettings } from '@/lib/settings'
import { todayLocal } from '@/lib/time'
import { getT } from '@/lib/i18n/server'
import { PageHeader } from '@/components/page-header'
import { WallDashboard } from '@/components/wall/wall-dashboard'

export const dynamic = 'force-dynamic'

export default async function WallPage() {
  await requireUser()
  const version = pageRevision('wall')
  const t = await getT()
  const today = todayLocal(getSettings().timezone)
  const data = cachedView('wall', `${version}:${today}`, getContributions)

  return (
    <>
      <RestoreTab />
      <LiveSync view="wall" version={version} />
      <PageHeader title={t('wall.title')} subtitle={t('wall.sub')} />

      <WallDashboard data={data} />
    </>
  )
}
