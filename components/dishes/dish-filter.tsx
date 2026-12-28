'use client'

import { memo, useDeferredValue, useMemo, useState } from 'react'
import { Search, X } from 'lucide-react'
import { useT } from '@/components/i18n-provider'
import { useDishPreferences } from './preferences'
import { dishSearchText, dishSearchWords } from '@/lib/dish-search'
import { tagStats } from '@/lib/dish-categories'
import { cn } from '@/lib/utils'

type Filterable = {
  id: string
  name: string
  description?: string | null
  tags: string[] | null
}

/** 登录后的菜品库和饭局筛选项。 */
export const SAVED = '__favorites__'
export const FREQUENT = '__frequent__'
export const PICKED = '__picked__'

export function useDishFilter<D extends Filterable>(dishes: D[]) {
  const [query, setQuery] = useState('')
  const [tag, setTag] = useState<string | null>(null)
  const deferredQuery = useDeferredValue(query)
  const tags = useMemo(() => tagStats(dishes), [dishes])
  const index = useMemo(
    () =>
      new Map(
        dishes.map((d) => [
          d.id,
          dishSearchText([d.name, d.description, ...(d.tags ?? [])].join(' ')),
        ]),
      ),
    [dishes],
  )
  const filtered = useMemo(() => {
    const words = dishSearchWords(deferredQuery)
    return dishes.filter(
      (d) =>
        (!tag || d.tags?.includes(tag)) &&
        words.every((w) => index.get(d.id)?.includes(w)),
    )
  }, [dishes, index, deferredQuery, tag])

  return { query, setQuery, tag, setTag, tags, filtered }
}

export const DishFilterBar = memo(function DishFilterBar({
  query,
  onQuery,
  tag,
  onTag,
  tags,
  total,
  pickedCount,
  className,
  trailing,
}: {
  query: string
  onQuery: (q: string) => void
  tag: string | null
  onTag: (t: string | null) => void
  tags: { tag: string; count: number }[]
  total: number
  /** 传入则显示「已点 N」芯片 */
  pickedCount?: number
  className?: string
  /** 搜索框右侧的附加控件（如视图切换） */
  trailing?: React.ReactNode
}) {
  const t = useT()
  const prefs = useDishPreferences()
  // 菜少时没必要搜索/筛选，别给界面添噪音
  const showSearch = total > 0 || Boolean(query)
  const showChips = total > 0

  if (!showSearch && !showChips && !trailing) return null

  return (
    <div className={cn('dish-filters space-y-2.5', className)}>
      {(showSearch || trailing) && (
        <div className="flex items-center gap-2">
          {showSearch && (
            <div className="mf-inset flex h-10 min-w-0 flex-1 items-center gap-2 px-3.5 focus-within:ring-2 focus-within:ring-accent/50">
              <Search className="h-4 w-4 shrink-0 text-secondary/70" />
              <input
                type="search"
                maxLength={256}
                inputMode="search"
                enterKeyHint="search"
                value={query}
                onChange={(e) => onQuery(e.target.value)}
                aria-label={t('filter.searchLabel')}
                placeholder={t('filter.searchPh')}
                className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-secondary/70 sm:text-[15px] [&::-webkit-search-cancel-button]:hidden"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => onQuery('')}
                  aria-label={t('filter.clear')}
                  className="-mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-secondary/20 text-secondary"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
          {trailing}
        </div>
      )}

      {showChips && (
        <div className="mf-rail -mx-4 px-4 pb-0.5">
          <button
            type="button"
            className="mf-filter-chip"
            aria-pressed={tag === null}
            onClick={() => onTag(null)}
          >
            {t('filter.all')}
          </button>
          {pickedCount !== undefined && pickedCount > 0 && (
            <button
              type="button"
              className="mf-filter-chip"
              aria-pressed={tag === PICKED}
              onClick={() => onTag(tag === PICKED ? null : PICKED)}
            >
              {t('filter.picked')}
              <span className="mf-count">{pickedCount}</span>
            </button>
          )}
          {prefs &&
            [SAVED, FREQUENT].map((key) => (
              <button
                key={key}
                type="button"
                className="mf-filter-chip"
                aria-pressed={tag === key}
                onClick={() => onTag(tag === key ? null : key)}
              >
                {t(key === SAVED ? 'filter.favorites' : 'filter.frequent')}
              </button>
            ))}
          {tags.map(({ tag: name, count }) => (
            <button
              key={name}
              type="button"
              className="mf-filter-chip"
              aria-pressed={tag === name}
              onClick={() => onTag(tag === name ? null : name)}
            >
              {name}
              <span className="mf-count">{count}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
})

/** 筛选后为空时的提示 */
export function NoMatch({
  tag,
  onReset,
  onBroaden,
}: {
  tag: string | null
  onReset: () => void
  onBroaden?: () => void
}) {
  const t = useT()
  return (
    <div className="mf-inset flex flex-col items-center gap-2 rounded-2xl p-6 text-center text-sm text-secondary">
      <p role="status">
        {t(
          tag === SAVED
            ? 'filter.emptyFavorites'
            : tag === FREQUENT
              ? 'filter.emptyFrequent'
              : 'filter.noMatch',
        )}
      </p>
      {onBroaden && (
        <button
          type="button"
          className="min-h-10 font-semibold text-accent"
          onClick={onBroaden}
        >
          {t('filter.broaden')}
        </button>
      )}
      <button
        type="button"
        onClick={onReset}
        className="min-h-10 font-medium text-accent"
      >
        {t('filter.reset')}
      </button>
    </div>
  )
}
