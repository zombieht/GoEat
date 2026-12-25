'use client'

import { memo, useEffect, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronRight, Loader2, Star } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { List } from '@/components/ui/list'
import { useTabMemory } from '@/components/tab-memory'
import { useT } from '@/components/i18n-provider'
import { loadHistory } from '@/lib/actions/meal-history'
import type { HistoryPage } from '@/lib/meal-history'
import { cn } from '@/lib/utils'

const HistoryRows = memo(function HistoryRows({ page }: { page: HistoryPage }) {
  const t = useT()
  return page.rows.map((row) => (
    <Link
      key={row.id}
      href={`/meals/${row.id}`}
      prefetch={false}
      className="mf-row mf-row-inset mf-row-press"
    >
      <span
        className={cn(
          'flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[11px] text-[18px]',
          row.cancelled ? 'bg-[rgb(217,83,79,0.12)]' : 'bg-trough',
        )}
      >
        {row.emoji}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium text-ink">
          {row.title}
        </span>
        <span className="mt-0.5 block truncate text-xs text-secondary">
          {row.sub}
        </span>
      </span>
      {row.cancelled ? (
        <Badge tone="danger">{t('status.cancelled')}</Badge>
      ) : row.rating ? (
        <span className="inline-flex shrink-0 items-center gap-0.5 text-sm font-medium text-[var(--mf-warn-icon)]">
          <Star className="h-3.5 w-3.5 fill-current" />
          {row.rating.toFixed(1)}
        </span>
      ) : null}
      <ChevronRight className="h-4 w-4 shrink-0 text-secondary/50" />
    </Link>
  ))
})

export function MealHistory({
  initial,
  scope,
  version,
  includeEmpty,
}: {
  scope: string
  initial: HistoryPage
  version: string
  includeEmpty: boolean
}) {
  const router = useRouter()
  const t = useT()
  const { history } = useTabMemory()
  const [pages, setPages] = useState<HistoryPage[]>(() => {
    const cached = history.get(includeEmpty)
    return cached?.scope === scope ? cached.pages : []
  })
  useEffect(() => {
    history.set(includeEmpty, { scope, pages })
  }, [history, includeEmpty, scope, pages])
  const [pending, startTransition] = useTransition()
  const [failed, setFailed] = useState(false)
  const next = (pages.at(-1) ?? initial).next

  function more() {
    if (!next || pending) return
    setFailed(false)
    startTransition(async () => {
      try {
        const page = await loadHistory(next, includeEmpty, version)
        if (!page) router.refresh()
        else setPages((previous) => [...previous, page])
      } catch {
        setFailed(true)
      }
    })
  }

  return (
    <>
      <List>
        <HistoryRows page={initial} />
        {pages.map((page) => (
          <HistoryRows key={page.rows[0]?.id} page={page} />
        ))}
      </List>
      {next && (
        <div className="mt-4 text-center">
          <button
            type="button"
            disabled={pending}
            aria-busy={pending}
            onClick={more}
            className="mf-outline inline-flex h-10 items-center gap-2 rounded-full px-5 text-sm font-medium text-accent"
          >
            {pending && <Loader2 className="size-4 motion-safe:animate-spin" />}
            {failed ? t('home.failed') : t('meals.loadMore')}
          </button>
        </div>
      )}
    </>
  )
}
