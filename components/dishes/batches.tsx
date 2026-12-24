'use client'

import { useState, useMemo } from 'react'
import { useLocale } from '@/components/i18n-provider'

const INITIAL_SIZE = 12
const PAGE_SIZE = 30

// Limit rendered cards, while keeping the full collection searchable.
export function useBatches<T>(items: T[], query: string, tag: string | null) {
  const zh = useLocale() === 'zh'
  const [page, setPage] = useState({ query, tag, limit: INITIAL_SIZE })
  const limit =
    page.query === query && page.tag === tag ? page.limit : INITIAL_SIZE
  const more =
    limit < items.length ? (
      <button
        type="button"
        className="mf-outline mt-4 w-full py-3 text-sm font-medium text-accent"
        onClick={() => setPage({ query, tag, limit: limit + PAGE_SIZE })}
      >
        {zh ? '加载更多' : 'Load more'} · {limit} / {items.length}
      </button>
    ) : null
  const visible = useMemo(() => items.slice(0, limit), [items, limit])
  return { visible, more }
}
