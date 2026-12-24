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
import { useRouter } from 'next/navigation'
import { BookOpen, Check, Minus, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useT } from '@/components/i18n-provider'
import { createOrderBatch } from '@/lib/order-batch'
import type { OrderSummary } from '@/lib/order-summary'
import { DishThumb } from '@/components/dishes/dish-thumb'
import { DishRow } from '@/components/dishes/dish-card'
import { LazyDish } from '@/components/dishes/lazy-dish'
import { DishFilterBar, NoMatch } from '@/components/dishes/dish-filter'
import { ViewModeToggle, useViewMode } from '@/components/dishes/view-mode'
import { RandomPick } from '@/components/meals/random-pick'
import { List } from '@/components/ui/list'
import { Button } from '@/components/ui/button'
import type { DishPreview as PickDish } from '@/lib/dish-list'

const MAX_QTY = 99

function Stepper({
  qty,
  onChange,
  compact,
}: {
  qty: number
  onChange: (n: number) => void
  compact?: boolean
}) {
  const t = useT()
  const size = compact ? 'h-7 w-7' : 'h-8 w-8'
  if (qty === 0) {
    return (
      <button
        type="button"
        onClick={() => onChange(1)}
        aria-label={t('picker.add')}
        className={cn(
          size,
          'flex shrink-0 items-center justify-center rounded-full border border-accent/40 text-accent active:bg-tint',
        )}
      >
        <Plus className="h-4 w-4" strokeWidth={2.5} />
      </button>
    )
  }
  return (
    <div className="flex shrink-0 items-center gap-1 rounded-full bg-tint p-0.5">
      <button
        type="button"
        onClick={() => onChange(qty - 1)}
        aria-label={t('picker.minus')}
        className={cn(
          size,
          'flex items-center justify-center rounded-full text-accent active:bg-black/5',
        )}
      >
        <Minus className="h-4 w-4" strokeWidth={2.5} />
      </button>
      <span className="min-w-[1.25rem] text-center text-sm font-semibold tabular-nums text-accent">
        {qty}
      </span>
      <button
        type="button"
        onClick={() => onChange(Math.min(MAX_QTY, qty + 1))}
        aria-label={t('picker.plus')}
        className={cn(
          size,
          'flex items-center justify-center rounded-full bg-accent-strong text-white',
        )}
      >
        <Plus className="h-4 w-4" strokeWidth={2.5} />
      </button>
    </div>
  )
}

export function OrderPicker({
  mealId,
  catalog,
  initialQty,
  flushRef,
  onSave,
  deadline,
  recentDishIds,
  mealType,
}: {
  mealId: string
  mealType: 'breakfast' | 'lunch' | 'dinner'
  catalog: Catalog
  /** 我已点的：dishId → 份数 */
  initialQty: Record<string, number>
  flushRef: React.Ref<() => Promise<boolean>>
  onSave: (summary: OrderSummary) => void
  deadline: number
  /** 最近几天吃过的菜（「随便来点」时少推荐） */
  recentDishIds: string[]
}) {
  const router = useRouter()
  const t = useT()
  const [optimistic, setOptimistic] = useState<Record<string, number>>({})
  const qty = useMemo(
    () => ({ ...initialQty, ...optimistic }),
    [initialQty, optimistic],
  )
  const [error, setError] = useState('')
  const [detail, setDetail] = useState<PickDish | null>(null)
  const queue = useRef<ReturnType<typeof createOrderBatch> | null>(null)
  useImperativeHandle(
    flushRef,
    () => () => queue.current?.flush() ?? Promise.resolve(true),
    [],
  )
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
  }, [mealId, router, failure])
  const pickedIds = useMemo(
    () => new Set(Object.keys(qty).filter((id) => qty[id] > 0)),
    [qty],
  )
  const { query, setQuery, tag, setTag, tags, visible, more, empty } =
    useCatalog(catalog, pickedIds)
  const [mode, setMode] = useViewMode(
    'goeat.picker.view',
    catalog.mode,
    'gancook.picker.view',
  )

  const change = useCallback(
    (dishId: string, next: number) => {
      setOptimistic((prev) => ({ ...prev, [dishId]: next }))
      setError('')
      queue.current?.set(dishId, next, deadline * 1000 - Date.now() < 1500)
    },
    [deadline],
  )

  if (catalog.first.total === 0) {
    return (
      <p className="mf-inset rounded-2xl p-4 text-center text-sm text-secondary">
        {t('picker.empty')}
      </p>
    )
  }

  return (
    <div className="dish-browser">
      <div className="sticky top-0 z-20 -mx-4 mb-3 bg-base/92 px-4 pb-3 pt-2 backdrop-blur-md">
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
          tag={query ? null : tag}
          onReset={() => {
            setQuery('')
            setTag(null)
          }}
        />
      ) : mode === 'list' ? (
        <List>
          {visible.map((d) => (
            <OrderItem
              key={d.id}
              d={d}
              n={qty[d.id] ?? 0}
              list={true}
              change={change}
              setDetail={setDetail}
            />
          ))}
        </List>
      ) : (
        <div className="dish-grid grid grid-cols-2 sm:grid-cols-3 gap-3">
          {visible.map((d) => (
            <OrderItem
              key={d.id}
              d={d}
              n={qty[d.id] ?? 0}
              list={false}
              change={change}
              setDetail={setDetail}
            />
          ))}
        </div>
      )}

      {more}
      {detail && (
        <LazyDish
          key={detail.id}
          id={detail.id}
          name={detail.name}
          onClose={() => setDetail(null)}
          footer={() => (
            <Button
              className="w-full"
              variant={(qty[detail.id] ?? 0) > 0 ? 'secondary' : 'primary'}
              onClick={() => {
                change(detail.id, (qty[detail.id] ?? 0) > 0 ? 0 : 1)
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
  change,
  setDetail,
}: {
  d: PickDish
  n: number
  list: boolean
  change: (id: string, next: number) => void
  setDetail: (dish: PickDish) => void
}) {
  const t = useT()
  const hasInfo = (d: PickDish) =>
    Boolean(d.hasInstructions || d.description || d.imagePath)

  return list ? (
    <DishRow
      dish={d}
      onClick={() => change(d.id, n > 0 ? 0 : 1)}
      trailing={
        <span className="flex items-center gap-1.5">
          <Favorite dish={d} />
          {hasInfo(d) && (
            <button
              type="button"
              onClick={() => setDetail(d)}
              aria-label={t('picker.howTo')}
              className="flex h-8 w-8 items-center justify-center rounded-full text-secondary/70 active:bg-black/5"
            >
              <BookOpen className="h-[17px] w-[17px]" />
            </button>
          )}
          <Stepper qty={n} onChange={(v) => change(d.id, v)} />
        </span>
      }
    />
  ) : (
    <div
      className={cn(
        'mf-raised relative overflow-hidden p-0',
        n > 0 && 'ring-2 ring-accent ring-offset-2 ring-offset-base',
      )}
    >
      <button
        type="button"
        onClick={() => change(d.id, n > 0 ? 0 : 1)}
        className="mf-pressable block w-full text-left"
      >
        <DishThumb
          name={d.name}
          imagePath={d.imagePath}
          tags={d.tags}
          sizes="(max-width: 640px) 45vw, 240px"
          className="aspect-[1.4] w-full"
          emojiClassName="text-[34px]"
        />
        <p className="truncate px-3 py-3 text-sm font-semibold tracking-[-0.01em] text-ink">
          {d.name}
        </p>
      </button>
      {hasInfo(d) && (
        <button
          type="button"
          onClick={() => setDetail(d)}
          aria-label={t('picker.howTo')}
          className="absolute left-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-surface/85 text-secondary backdrop-blur"
        >
          <BookOpen className="h-[15px] w-[15px]" />
        </button>
      )}
      <Favorite floating dish={d} />
      {n === 0 ? (
        <button
          className="order-add"
          aria-label={t('picker.add') + ' ' + d.name}
          onClick={() => change(d.id, 1)}
        >
          <Plus size={19} />
        </button>
      ) : (
        <>
          <span className="pointer-events-none absolute left-1/2 -translate-x-1/2 top-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-accent-strong px-1.5 text-xs font-bold text-white">
            {n > 1 ? `×${n}` : <Check className="h-4 w-4" strokeWidth={3} />}
          </span>
          <div className="absolute inset-x-0 bottom-[52px] flex justify-center">
            <span className="rounded-full bg-surface/90 shadow-sm backdrop-blur">
              <Stepper compact qty={n} onChange={(v) => change(d.id, v)} />
            </span>
          </div>
        </>
      )}
    </div>
  )
})
