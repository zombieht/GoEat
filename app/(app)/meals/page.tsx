import { RestoreTab } from '@/components/tab-memory'
import { cachedView } from '@/lib/view-cache'
import { LiveSync } from '@/components/live-sync'
import { pageRevision } from '@/lib/sync-server'
import Link from 'next/link'
import { Plus, UtensilsCrossed } from 'lucide-react'
import { requireUser, listMembers } from '@/lib/auth/user'
import { getSettings } from '@/lib/settings'
import {
  countEmptyHistoryMeals,
  listActiveMeals,
  listHistoryMeals,
  mealSummaries,
} from '@/lib/meals'
import { dayjs, todayLocal } from '@/lib/time'
import { getLocale, getT } from '@/lib/i18n/server'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { MealHistory } from '@/components/meals/meal-history'
import { HISTORY_SIZE, historyPage } from '@/lib/meal-history'
import { MealCard } from '@/components/meals/meal-card'
import { CreateMealDialog } from '@/components/meals/create-meal-dialog'

export const dynamic = 'force-dynamic'

export default async function MealsPage({
  searchParams,
}: {
  searchParams: Promise<{ empty?: string }>
}) {
  const me = await requireUser()
  const version = pageRevision('meals')
  const t = await getT()
  const tz = getSettings().timezone
  const sp = await searchParams
  const includeEmpty = sp.empty === '1'

  const historyVersion = pageRevision('history')
  const today = todayLocal(tz)
  const locale = await getLocale()
  const scope = JSON.stringify([
    historyVersion,
    includeEmpty,
    today,
    tz,
    locale,
  ])
  const { active, summaries, members } = cachedView(
    JSON.stringify(['active', me.id]),
    version,
    () => {
      const active = listActiveMeals()
      const summaries = mealSummaries(
        active.map((m) => m.id),
        me.id,
      )
      const members = new Map(listMembers().map((m) => [m.id, m.name]))
      return { active, summaries, members }
    },
  )
  const history = cachedView(`history:${includeEmpty}:${locale}`, scope, () => {
    const page = listHistoryMeals({ limit: HISTORY_SIZE, includeEmpty })
    const stats = mealSummaries(
      page.items.map((m) => m.id),
      me.id,
    )
    return historyPage(page, members, stats, tz, t)
  })
  const emptyCount = cachedView(
    'empty-meals',
    historyVersion,
    countEmptyHistoryMeals,
  )
  const tomorrow = dayjs(today).add(1, 'day').format('YYYY-MM-DD')
  const createBtn = (
    <CreateMealDialog today={today} tomorrow={tomorrow}>
      <Button size="sm">
        <Plus className="h-4 w-4" />
        {t('home.openMeal')}
      </Button>
    </CreateMealDialog>
  )

  const nothing =
    active.length === 0 && history.rows.length === 0 && emptyCount === 0

  return (
    <>
      <RestoreTab />
      <LiveSync view="meals" version={version} />
      <PageHeader title={t('meals.title')} action={createBtn} />

      {nothing ? (
        <EmptyState
          icon={<UtensilsCrossed />}
          title={t('meals.emptyTitle')}
          description={t('meals.emptyDesc')}
          action={
            <CreateMealDialog today={today} tomorrow={tomorrow}>
              <Button>
                <Plus className="h-4 w-4" />
                {t('meals.openFirst')}
              </Button>
            </CreateMealDialog>
          }
        />
      ) : (
        <>
          {active.length > 0 && (
            <div className="space-y-3">
              {active.map((m) => (
                <MealCard
                  key={m.id}
                  meal={m}
                  tz={tz}
                  cookName={m.cookId ? members.get(m.cookId) : null}
                  summary={summaries.get(m.id)}
                />
              ))}
            </div>
          )}

          <div className="mb-3 mt-7 flex items-center justify-between">
            <h2 className="mf-section">{t('meals.history')}</h2>
            {emptyCount > 0 && (
              <Link
                href={includeEmpty ? '/meals' : '/meals?empty=1'}
                scroll={false}
                className="text-xs font-medium text-accent"
              >
                {includeEmpty
                  ? t('meals.hideEmpty')
                  : t('meals.showEmpty', { n: emptyCount })}
              </Link>
            )}
          </div>

          {history.rows.length === 0 ? (
            <p className="mf-inset rounded-2xl p-5 text-center text-sm text-secondary">
              {emptyCount > 0
                ? t('meals.historyAllEmpty')
                : t('meals.historyNone')}
            </p>
          ) : (
            <MealHistory
              key={scope}
              scope={scope}
              version={historyVersion}
              includeEmpty={includeEmpty}
              initial={history}
            />
          )}
        </>
      )}
    </>
  )
}
