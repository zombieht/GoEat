import { RestoreTab } from '@/components/tab-memory'
import { cachedView } from '@/lib/view-cache'
import { pageRevision } from '@/lib/sync-server'
import Link from 'next/link'
import { ChevronLeft } from 'lucide-react'
import { requireUser } from '@/lib/auth/user'
import { getStoredLlmConfig } from '@/lib/llm/settings'
import { getSettings } from '@/lib/settings'
import { getT } from '@/lib/i18n/server'
import { listPantry } from '@/lib/services/pantry'
import { todayLocal } from '@/lib/time'
import { PageHeader } from '@/components/page-header'
import { PantryBoard } from '@/components/pantry/pantry-board'

export const dynamic = 'force-dynamic'

export default async function PantryPage() {
  await requireUser()
  const version = pageRevision('pantry')
  const t = await getT()
  const items = cachedView('pantry', version, listPantry)
  const llm = getStoredLlmConfig()
  const visionEnabled = llm.enabled && Boolean(llm.visionEnabled)
  const today = todayLocal(getSettings().timezone)

  return (
    <>
      <RestoreTab />
      <div className="mb-4">
        <Link
          href="/dishes"
          className="-ml-1 inline-flex items-center text-secondary"
        >
          <ChevronLeft className="h-5 w-5" />
          {t('nav.dishes')}
        </Link>
      </div>
      <PageHeader
        title={t('pantry.title')}
        subtitle={
          items.length > 0
            ? t('pantry.count', { n: items.length })
            : t('pantry.sub')
        }
      />
      <PantryBoard
        visionEnabled={visionEnabled}
        version={version}
        items={items}
        today={today}
      />
    </>
  )
}
