import { cookies } from 'next/headers'
import { dishPreferences } from '@/lib/preferences'
import { DishPreferences } from '@/components/dishes/preferences'
import { DISHES_VIEW_COOKIE, parseViewMode } from '@/lib/view-mode'
import { getCatalog } from '@/lib/catalog-server'
import { RestoreTab } from '@/components/tab-memory'
import { LiveSync } from '@/components/live-sync'
import { pageRevision } from '@/lib/sync-server'
import Link from 'next/link'
import { Plus, ChefHat, Refrigerator } from 'lucide-react'
import { requireUser } from '@/lib/auth/user'
import { getT, getLocale } from '@/lib/i18n/server'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { DishForm } from '@/components/dishes/dish-form'
import { DishLibrary } from '@/components/dishes/dish-library'
import { MenuTransfer } from '@/components/dishes/menu-transfer'

export const dynamic = 'force-dynamic'

export default async function DishesPage() {
  const me = await requireUser()
  const version = pageRevision('dishes')
  const t = await getT()
  const cookieStore = await cookies()
  const initialMode = parseViewMode(cookieStore.get(DISHES_VIEW_COOKIE)?.value)
  const catalog = getCatalog()
  const activeCount = catalog.first.total
  const count = activeCount + catalog.archived
  const suggestedTags = catalog.tags.map((x) => x.tag)

  return (
    <>
      <RestoreTab />
      <LiveSync view="dishes" version={version} />
      <PageHeader
        title={t('dishes.title')}
        subtitle={t('dishes.count', { n: activeCount })}
        action={
          <div className="flex items-center gap-2">
            <Link
              href="/pantry"
              aria-label={t('pantry.title')}
              title={t('pantry.title')}
              className="mf-outline flex h-9 w-9 items-center justify-center rounded-full text-secondary"
            >
              <Refrigerator className="h-[18px] w-[18px]" />
            </Link>
            <MenuTransfer dishCount={count} />
            <DishForm mode="create" suggestedTags={suggestedTags}>
              <Button size="sm">
                <Plus className="h-4 w-4" />
                {t('common.add')}
              </Button>
            </DishForm>
          </div>
        }
      />

      <Link
        href="/cookbook"
        className="mb-3 inline-flex text-sm font-semibold text-accent"
      >
        HowToCook ·{' '}
        {(await getLocale()) === 'zh' ? '图解菜谱' : 'Illustrated recipes'} ↗
      </Link>
      {count === 0 ? (
        <EmptyState
          icon={<ChefHat />}
          title={t('dishes.emptyTitle')}
          description={t('dishes.emptyDesc')}
          action={
            <DishForm mode="create" suggestedTags={suggestedTags}>
              <Button>
                <Plus className="h-4 w-4" />
                {t('dishes.addFirst')}
              </Button>
            </DishForm>
          }
        />
      ) : (
        <DishPreferences initial={dishPreferences(me.id)}>
          <DishLibrary
            catalog={catalog}
            meId={me.id}
            isAdmin={me.isAdmin}
            initialMode={initialMode}
          />
        </DishPreferences>
      )}
    </>
  )
}
