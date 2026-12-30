'use client'
import type { Catalog } from '@/lib/catalog-page'
import { useCatalog, useArchived } from '@/components/dishes/catalog-browser'
import { Favorite } from '@/components/dishes/preferences'

import { memo, useEffect, useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { useT } from '@/components/i18n-provider'
import { DishCard, DishRow } from '@/components/dishes/dish-card'
import { DishForm } from '@/components/dishes/dish-form'
import { LazyDish, readCoverSrc } from './lazy-dish'
import type { DishPreview } from '@/lib/dish-list'
import { DishFilterBar, NoMatch } from '@/components/dishes/dish-filter'
import { ViewModeToggle, useViewMode } from '@/components/dishes/view-mode'
import { DISHES_VIEW_COOKIE, type ViewMode } from '@/lib/view-mode'
import { List } from '@/components/ui/list'
import { cn } from '@/lib/utils'
import type { Dish } from '@/lib/db/schema'

type LibraryDish = DishPreview
type SelectedDish = LibraryDish & { coverSrc?: string }

const LibraryItem = memo(function LibraryItem({
  dish,
  grid,
  dimmed,
  priority,
  eager,
  select,
}: {
  dish: LibraryDish
  grid: boolean
  dimmed: boolean
  priority: boolean
  eager: boolean
  select: (dish: SelectedDish) => void
}) {
  // 只为本次看见过等待状态的菜品播放完成动画。
  const pending =
    !!dish.coverStatus && !['failed', 'paused'].includes(dish.coverStatus)
  const [waiting, setWaiting] = useState(pending)
  const finishing = waiting && !!dish.imagePath
  if (!finishing && waiting !== pending) setWaiting(pending)
  useEffect(() => {
    if (!finishing) return
    const delay = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 0
      : 700
    const timer = window.setTimeout(() => setWaiting(false), delay)
    return () => window.clearTimeout(timer)
  }, [finishing])
  const coverStatus = finishing ? 'complete' : dish.coverStatus
  const onClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    select({ ...dish, coverSrc: readCoverSrc(event.currentTarget) })
  }
  const favorite = !dimmed && <Favorite floating={grid} dish={dish} />
  return grid ? (
    <div className="relative min-w-0">
      <DishCard
        coverStatus={coverStatus}
        dish={dish}
        dimmed={dimmed}
        priority={priority}
        eager={eager}
        onClick={onClick}
      />
      {favorite}
    </div>
  ) : (
    <DishRow
      coverStatus={coverStatus}
      dish={dish}
      dimmed={dimmed}
      priority={priority}
      eager={eager}
      onClick={onClick}
      trailing={favorite}
    />
  )
})

const LibraryItems = memo(function LibraryItems({
  list,
  dimmed = false,
  grid,
  select,
}: {
  list: LibraryDish[]
  dimmed?: boolean
  grid: boolean
  select: (dish: SelectedDish) => void
}) {
  const items = list.map((dish, index) => (
    <LibraryItem
      key={dish.id}
      dish={dish}
      dimmed={dimmed}
      priority={!dimmed && index < 4}
      eager={!dimmed && index < 12}
      grid={grid}
      select={select}
    />
  ))
  return grid ? (
    <div className="dish-grid grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
      {items}
    </div>
  ) : (
    <List>{items}</List>
  )
})

export function DishLibrary({
  catalog,
  meId,
  isAdmin,
  initialMode,
  initialQuery,
}: {
  catalog: Catalog
  meId: string
  isAdmin: boolean
  initialMode?: ViewMode
  initialQuery?: string
}) {
  const t = useT()
  const { query, setQuery, tag, setTag, tags, visible, more, empty, loading } =
    useCatalog(catalog, undefined, initialQuery)
  const archived = useArchived(catalog)
  const [mode, setMode] = useViewMode(
    'goeat.dishes.view',
    initialMode ?? catalog.mode,
    'gancook.dishes.view',
    DISHES_VIEW_COOKIE,
    Boolean(initialMode),
  )

  // 整页只挂一个编辑表单 / 详情弹窗（菜多时每道菜一个实例会很卡）
  const [selected, setSelected] = useState<SelectedDish | null>(null)

  const suggestedTags = useMemo(() => tags.map((x) => x.tag), [tags])

  const [editing, setEditing] = useState<Dish | null>(null)
  const canManage = (d: Dish) => d.createdBy === meId || isAdmin
  return (
    <div className="dish-browser">
      <div className="sticky top-0 z-20 -mx-4 mb-4 bg-base px-4 pb-3 pt-2">
        <DishFilterBar
          query={query}
          onQuery={setQuery}
          tag={tag}
          onTag={setTag}
          tags={tags}
          total={catalog.first.total}
          trailing={<ViewModeToggle mode={mode} onChange={setMode} />}
        />
      </div>

      {empty && catalog.first.total > 0 ? (
        <NoMatch
          tag={query.trim() ? null : tag}
          onBroaden={query.trim() && tag ? () => setTag(null) : undefined}
          onReset={() => {
            setQuery('')
            setTag(null)
          }}
        />
      ) : (
        <div
          aria-busy={loading || undefined}
          className={cn(
            'transition-opacity duration-150',
            loading && 'opacity-55',
          )}
        >
          <LibraryItems
            list={visible}
            grid={mode === 'grid'}
            select={setSelected}
          />
        </div>
      )}

      {more}
      {catalog.archived > 0 && (
        <div className="mt-7">
          <button
            type="button"
            aria-expanded={archived.open}
            onClick={archived.toggle}
            className="mf-section mb-3 inline-flex items-center gap-1"
          >
            {t('dishes.archivedN', { n: catalog.archived })}
            <ChevronDown
              className={`h-4 w-4 transition-transform ${archived.open ? 'rotate-180' : ''}`}
            />
          </button>
          {archived.open && (
            <LibraryItems
              list={archived.visible}
              dimmed
              grid={mode === 'grid'}
              select={setSelected}
            />
          )}
          {archived.more}
        </div>
      )}

      {editing && canManage(editing) ? (
        <DishForm
          key={editing.id}
          mode="edit"
          dish={editing}
          open
          onOpenChange={(open) => {
            if (!open) setEditing(null)
          }}
          suggestedTags={suggestedTags}
        />
      ) : (
        selected && (
          <LazyDish
            key={selected.id}
            id={selected.id}
            name={selected.name}
            preview={selected}
            version={catalog.version}
            onClose={() => setSelected(null)}
            footer={(dish) =>
              dish &&
              canManage(dish) && (
                <button
                  type="button"
                  className="mf-outline w-full py-3"
                  onClick={() => {
                    setSelected(null)
                    setEditing(dish)
                  }}
                >
                  {t('dishform.editTitle')}
                </button>
              )
            }
          />
        )
      )}
    </div>
  )
}
