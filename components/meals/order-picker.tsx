'use client'
import type { Catalog } from '@/lib/catalog-page'
import { useCatalog } from '@/components/dishes/catalog-browser'
import { Favorite } from '@/components/dishes/preferences'

import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  useCallback,
  memo,
} from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Check, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/components/i18n-provider'
import { createOrderBatch } from '@/lib/order-batch'
import type { OrderSummary } from '@/lib/order-summary'
import { DishThumb } from '@/components/dishes/dish-thumb'
import { DishRow } from '@/components/dishes/dish-card'
import { LazyDish, readCoverSrc } from '@/components/dishes/lazy-dish'
import { DishFilterBar, NoMatch } from '@/components/dishes/dish-filter'
import { ViewModeToggle, useViewMode } from '@/components/dishes/view-mode'
import { PICKER_VIEW_COOKIE, type ViewMode } from '@/lib/view-mode'
import { RandomPick } from '@/components/meals/random-pick'
import { List } from '@/components/ui/list'
import { Button } from '@/components/ui/button'
import type { DishPreview as PickDish } from '@/lib/dish-list'

type DetailDish = PickDish & { coverSrc?: string }

export type OptimisticOrderMap = Record<
  string,
  { quantity: 0 | 1; dish?: PickDish }
>

export type OrderPickerHandle = {
  flush: () => Promise<boolean>
  remove: (dishId: string, scope: 'mine' | 'all') => Promise<boolean>
}

export function OrderPicker({
  mealId,
  catalog,
  initialMode,
  initialQty,
  optimistic,
  setOptimistic,
  pickerRef,
  onSave,
  deadline,
  recentDishIds,
  mealType,
  deadlineTime,
}: {
  mealId: string
  deadlineTime: string
  mealType: 'breakfast' | 'lunch' | 'dinner'
  catalog: Catalog
  initialMode?: ViewMode
  /** 我已点的：dishId → 份数 */
  initialQty: Record<string, number>
  optimistic: OptimisticOrderMap
  setOptimistic: React.Dispatch<React.SetStateAction<OptimisticOrderMap>>
  pickerRef: React.Ref<OrderPickerHandle>
  onSave: (summary: OrderSummary) => void
  deadline: number
  /** 最近几天吃过的菜（「随便来点」时少推荐） */
  recentDishIds: string[]
}) {
  const router = useRouter()
  const t = useT()
  const qty = useMemo(() => {
    const next: Record<string, number> = { ...initialQty }
    for (const [id, entry] of Object.entries(optimistic)) {
      next[id] = entry.quantity
    }
    return next
  }, [initialQty, optimistic])
  const [error, setError] = useState('')
  const [detail, setDetail] = useState<DetailDish | null>(null)
  const queue = useRef<ReturnType<typeof createOrderBatch> | null>(null)
  const save = useRef(onSave)
  const failure = t('home.failed')
  useEffect(() => {
    save.current = onSave
  }, [onSave])
  useEffect(() => {
    let mounted = true
    const batch = createOrderBatch(async (changes) => {
      try {
        const response = await fetch(
          '/api/meals/' + encodeURIComponent(mealId) + '/orders',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-GoEat': 'orders',
            },
            body: JSON.stringify(changes),
            keepalive: true,
          },
        )
        if (!response.ok) throw Error('Order update failed')
        const { summary, errors } = (await response.json()) as {
          summary: OrderSummary
          errors: Record<string, string>
        }
        if (!mounted) return
        save.current(summary)
        const message = Object.values(errors)[0]
        if (message) setError(message)
        return !message
      } catch {
        if (mounted) {
          setError(failure)
          router.refresh()
        }
        return false
      } finally {
        // 在途时又点过的菜仍显示最新值，等待下一批确认。
        const settled = changes.filter((c) => !batch.has(c.dishId))
        if (mounted)
          setOptimistic((prev) => {
            const next = { ...prev }
            for (const { dishId } of settled) delete next[dishId]
            return next
          })
      }
    })
    queue.current = batch
    const flush = () => {
      void batch.flush()
    }
    const hide = () => {
      if (document.hidden) flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', hide)
    return () => {
      mounted = false
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', hide)
      flush()
    }
  }, [mealId, router, failure, setOptimistic])
  const pickedIds = useMemo(
    () => new Set(Object.keys(qty).filter((id) => qty[id] > 0)),
    [qty],
  )
  const { query, setQuery, tag, setTag, tags, visible, more, empty, loading } =
    useCatalog(catalog, pickedIds)
  const [mode, setMode] = useViewMode(
    'goeat.picker.view',
    initialMode ?? catalog.mode,
    'gancook.picker.view',
    PICKER_VIEW_COOKIE,
    Boolean(initialMode),
  )

  const change = useCallback(
    (dishId: string, next: 0 | 1, dish?: PickDish) => {
      setOptimistic((prev) => ({
        ...prev,
        [dishId]: { quantity: next, dish: dish ?? prev[dishId]?.dish },
      }))
      setError('')
      queue.current?.set(dishId, next, deadline * 1000 - Date.now() < 1500)
    },
    [deadline, setOptimistic],
  )

  useImperativeHandle(
    pickerRef,
    () => ({
      flush: () => queue.current?.flush() ?? Promise.resolve(true),
      remove: (dishId, scope) => {
        const batch = queue.current
        if (!batch) return Promise.resolve(false)
        if (scope === 'all') {
          setError('')
          return batch.removeAll(dishId)
        }
        change(dishId, 0)
        return batch.flush()
      },
    }),
    [change],
  )

  if (catalog.first.total === 0) {
    return (
      <p className="mf-inset rounded-2xl p-4 text-center text-sm text-secondary">
        {t('picker.empty')}
        <Link href="/dishes" className="mt-2 block font-semibold text-accent">
          {t('nav.dishes')}
        </Link>
      </p>
    )
  }

  return (
    <div className="dish-browser">
      <div className="sticky top-0 z-20 -mx-4 mb-1 bg-base px-4 pb-2 pt-2 min-[960px]:mb-3 min-[960px]:pb-3">
        <div className="mb-2 flex items-center justify-between gap-2 text-sm min-[960px]:hidden">
          <span className="min-w-0 truncate font-semibold text-ink">
            {t('meal.' + mealType)} · {t('home.closes', { time: deadlineTime })}
          </span>
          <span className="text-accent" role="status">
            {t('detail.mine', { n: pickedIds.size })}
          </span>
        </div>
        <DishFilterBar
          query={query}
          onQuery={setQuery}
          tag={tag}
          onTag={setTag}
          tags={tags}
          total={catalog.first.total}
          pickedCount={pickedIds.size}
          trailing={
            <>
              <RandomPick
                mealId={mealId}
                catalog={catalog}
                pickedIds={pickedIds}
                recentDishIds={recentDishIds}
                mealType={mealType}
              />
              <ViewModeToggle mode={mode} onChange={setMode} />
            </>
          }
        />
      </div>

      {error && <p className="mb-2 text-sm text-danger">{error}</p>}

      {empty ? (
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
          {mode === 'list' ? (
            <List>
              {visible.map((d, index) => (
                <OrderItem
                  key={d.id}
                  d={d}
                  n={qty[d.id] ?? 0}
                  list={true}
                  priority={index < 2}
                  eager={index < 6}
                  change={change}
                  setDetail={setDetail}
                />
              ))}
            </List>
          ) : (
            <div className="dish-grid grid grid-cols-2 sm:grid-cols-3 gap-3">
              {visible.map((d, index) => (
                <OrderItem
                  key={d.id}
                  d={d}
                  n={qty[d.id] ?? 0}
                  list={false}
                  priority={index < 2}
                  eager={index < 6}
                  change={change}
                  setDetail={setDetail}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {more}
      {detail && (
        <LazyDish
          bottomSheet
          key={detail.id}
          id={detail.id}
          name={detail.name}
          preview={detail}
          version={catalog.version}
          onClose={() => setDetail(null)}
          footer={() => (
            <Button
              className="w-full"
              variant={(qty[detail.id] ?? 0) > 0 ? 'secondary' : 'primary'}
              onClick={() => {
                change(detail.id, (qty[detail.id] ?? 0) > 0 ? 0 : 1, detail)
                setDetail(null)
              }}
            >
              {(qty[detail.id] ?? 0) > 0
                ? t('picker.unpick')
                : t('picker.pickThis')}
            </Button>
          )}
        />
      )}
    </div>
  )
}

const OrderItem = memo(function OrderItem({
  d,
  n,
  list,
  priority,
  eager,
  change,
  setDetail,
}: {
  d: PickDish
  n: number
  list: boolean
  priority: boolean
  eager: boolean
  change: (id: string, next: 0 | 1, dish?: PickDish) => void
  setDetail: (dish: DetailDish) => void
}) {
  const t = useT()
  const picked = n > 0
  const showDetail = (event: React.MouseEvent<HTMLButtonElement>) =>
    setDetail({ ...d, coverSrc: readCoverSrc(event.currentTarget) })

  const orderButton = (
    <button
      type="button"
      className="order-add pointer-events-auto mf-pressable"
      aria-label={t(picked ? 'picker.unpick' : 'picker.add') + ' ' + d.name}
      onClick={() => change(d.id, picked ? 0 : 1, d)}
    >
      {picked ? <Check size={19} strokeWidth={3} /> : <Plus size={19} />}
    </button>
  )

  return list ? (
    <DishRow
      dish={d}
      priority={priority}
      eager={eager}
      onClick={showDetail}
      trailing={
        <span className="flex items-center gap-1.5">
          <Favorite dish={d} />
          {orderButton}
        </span>
      }
    />
  ) : (
    <div
      className={cn(
        'mf-raised relative overflow-hidden p-0',
        picked && 'ring-2 ring-accent ring-offset-2 ring-offset-base',
      )}
    >
      <button
        type="button"
        onClick={showDetail}
        aria-haspopup="dialog"
        aria-label={t('picker.howTo') + ' ' + d.name}
        className="mf-pressable block w-full text-left"
      >
        <DishThumb
          name={d.name}
          imagePath={d.imagePath}
          tags={d.tags}
          priority={priority}
          eager={eager}
          sizes="(max-width: 640px) 45vw, 240px"
          className="aspect-[1.4] w-full"
          emojiClassName="text-[34px]"
        />
        <p className="truncate px-3 py-3 text-sm font-semibold tracking-[-0.01em] text-ink">
          {d.name}
        </p>
      </button>
      <Favorite floating dish={d} />
      <div className="pointer-events-none absolute inset-x-0 top-0 aspect-[1.4]">
        {orderButton}
      </div>
    </div>
  )
})
