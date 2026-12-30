'use client'

import {
  memo,
  useCallback,
  useDeferredValue,
  useMemo,
  useState,
  useTransition,
} from 'react'
import dynamic from 'next/dynamic'
import { LiveSync } from '@/components/live-sync'
import {
  AlarmClock,
  Check,
  Ellipsis,
  Minus,
  Plus,
  Refrigerator,
  Search,
  Snowflake,
  Warehouse,
  X,
} from 'lucide-react'
import { List } from '@/components/ui/list'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { EmptyState } from '@/components/ui/empty-state'
import { useT } from '@/components/i18n-provider'
import { useToast } from '@/components/ui/toast'
import { markPantryUsedUp, restockPantryItem } from '@/lib/actions/pantry'
import { PantryQuickBar } from './pantry-quick-bar'
import { useQuantities } from './use-quantities'
import {
  expiryState,
  fmtQuantity,
  isStepCountUnit,
  PANTRY_LOCATIONS,
  type PantryLocation,
} from '@/lib/pantry'
import type { PantryItem } from '@/lib/db/schema'

const PantryForm = dynamic(
  () => import('./pantry-form').then((m) => m.PantryForm),
  { loading: () => null },
)

const PantryClearDialog = dynamic(
  () => import('./pantry-clear-dialog').then((m) => m.PantryClearDialog),
  { loading: () => null },
)

const LOC_ICON = {
  fridge: Refrigerator,
  freezer: Snowflake,
  pantry: Warehouse,
} as const

function ExpiryBadge({ item, today }: { item: PantryItem; today: string }) {
  const t = useT()
  const { state, days } = expiryState(item.expiresOn, today)
  if (state === 'none') return null
  if (state === 'expired')
    return <Badge className="shrink-0" tone="danger">{t('pantry.expired')}</Badge>
  if (state === 'soon')
    return (
      <Badge className="shrink-0" tone="warn">
        {days === 0
          ? t('pantry.expiresToday')
          : t('pantry.expiresIn', { n: days! })}
      </Badge>
    )
  return null
}

function StockButton({
  item,
  restock = false,
  flush,
}: {
  item: PantryItem
  restock?: boolean
  flush?: () => Promise<void>
}) {
  const t = useT()
  const toast = useToast()
  const [pending, start] = useTransition()
  return (
    <Button
      type="button"
      variant="tonal"
      size="sm"
      loading={pending}
      aria-label={restock ? undefined : t('pantry.markUsed')}
      className="shrink-0 rounded-full px-3"
      onClick={() =>
        start(async () => {
          try {
            await flush?.()
            const result = restock
              ? await restockPantryItem(item.id)
              : await markPantryUsedUp(item.id)
            if (result.ok)
              toast.success(
                t(restock ? 'pantry.restockDone' : 'pantry.usedDone', {
                  name: item.name,
                }),
              )
            else toast.error(result.error)
          } catch {
            toast.error(t('home.failed'))
          }
        })
      }
    >
      {restock ? (
        <>
          <Plus className="h-4 w-4" />
          {item.name}
        </>
      ) : (
        <Check className="h-4 w-4" />
      )}
    </Button>
  )
}

const PantryRow = memo(function PantryRow({
  item,
  today,
  qty,
  edit,
  bump,
  flush,
}: {
  item: PantryItem
  today: string
  qty: number | null
  edit: (id: string) => void
  flush: () => Promise<void>
  bump: (id: string, delta: -1 | 1) => void
}) {
  const t = useT()
  const out = qty === 0
  const status = out ? t('pantry.outOfStock') : qty === null ? t('pantry.someLeft') : null
  const subtitle = [status, item.note].filter(Boolean).join(' · ')
  const step = isStepCountUnit(item.unit)
  const amount = (
    <button
      type="button"
      onClick={() => edit(item.id)}
      className={`mf-pressable h-8 max-w-[32vw] truncate whitespace-nowrap text-sm font-semibold tabular-nums text-accent ${step ? 'px-1.5' : 'rounded-full bg-tint px-3'}`}
    >
      {fmtQuantity(qty, item.unit)}
    </button>
  )
  return (
    <div className="mf-row">
      <button
        type="button"
        onClick={() => edit(item.id)}
        className={`min-w-0 flex-1 text-left ${out ? 'opacity-50' : ''}`}
      >
        <span className="flex items-center gap-2">
          <span className="truncate text-[15px] font-medium text-ink">
            {item.name}
          </span>
          <ExpiryBadge item={item} today={today} />
        </span>
        {subtitle && (
          <span className="mt-0.5 block truncate text-xs text-secondary">
            {subtitle}
          </span>
        )}
      </button>
      {qty === null ? (
        <StockButton item={item} flush={flush} />
      ) : step ? (
        <div className="flex shrink-0 items-center gap-1 rounded-full bg-tint p-0.5">
          <button
            type="button"
            aria-label={`${item.name} ${t('pantry.decrease')}`}
            disabled={qty <= 0}
            onClick={() => bump(item.id, -1)}
            className="mf-pressable flex h-8 w-8 items-center justify-center rounded-full text-accent active:bg-black/5 disabled:opacity-40"
          >
            <Minus className="h-4 w-4" strokeWidth={2.5} />
          </button>
          {amount}
          <button
            type="button"
            aria-label={`${item.name} ${t('pantry.increase')}`}
            onClick={() => bump(item.id, 1)}
            className="mf-pressable flex h-8 w-8 items-center justify-center rounded-full bg-accent-strong text-white active:opacity-85"
          >
            <Plus className="h-4 w-4" strokeWidth={2.5} />
          </button>
        </div>
      ) : !out ? (
        <div className="flex shrink-0 items-center gap-2">
          {amount}
          <StockButton item={item} flush={flush} />
        </div>
      ) : null}
    </div>
  )
})

export function PantryBoard({
  items,
  today,
  version,
  visionEnabled,
}: {
  visionEnabled: boolean
  version: string
  items: PantryItem[]
  today: string
}) {
  const t = useT()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [adding, setAdding] = useState<PantryLocation | null>(null)
  const [clearing, setClearing] = useState(false)
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const { overrides, bump, failed, saving, flush, flushBeforeClear, revision } =
    useQuantities(items, version)

  const edit = useCallback(
    (id: string) => {
      void flush()
      setEditingId(id)
    },
    [flush],
  )
  const editing =
    editingId && !saving ? items.find((item) => item.id === editingId) : null

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase()
    return q
      ? items.filter((i) =>
          `${i.name} ${i.note ?? ''}`.toLowerCase().includes(q),
        )
      : items
  }, [items, deferredQuery])

  // 已用完（数量 0）的不算「快过期」
  const expiring = useMemo(
    () =>
      items.filter((i) => {
        const s = expiryState(i.expiresOn, today).state
        return s === 'soon' || s === 'expired'
      }),
    [items, today],
  )
  const urgent = expiring.filter(
    (item) => (overrides.get(item.id) ?? item.quantity) !== 0,
  )

  const empty = items.filter(
    (item) => (overrides.get(item.id) ?? item.quantity) === 0,
  )
  const addButton = (
    <Button
      size="sm"
      onClick={() => {
        setEditingId(null)
        setAdding('fridge')
      }}
    >
      <Plus className="h-4 w-4" />
      {t('common.add')}
    </Button>
  )

  return (
    <>
      <LiveSync view="pantry" version={revision} />
      <PantryQuickBar visionEnabled={visionEnabled} flush={flush} />
      {empty.length > 0 && (
        <div className="mb-4 flex items-center gap-2">
          <span className="shrink-0 text-sm font-medium text-secondary">
            {t('pantry.restockTitle')}
          </span>
          <div className="mf-rail min-w-0 flex-1 py-1">
            {empty.map((item) => (
              <StockButton key={item.id} item={item} restock flush={flush} />
            ))}
          </div>
        </div>
      )}
      {failed && <p role="alert" className="mb-3 text-sm text-danger">{t('home.failed')}</p>}
      {items.length === 0 ? (
        <EmptyState
          icon={<Refrigerator />}
          title={t('pantry.emptyTitle')}
          description={t('pantry.emptyDesc')}
          action={addButton}
        />
      ) : (
        <>
          <div className="mb-4 flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-secondary/60" />
              <Input
                type="search"
                aria-label={t('pantry.search')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('pantry.search')}
                className="pl-10 pr-10 [&::-webkit-search-cancel-button]:hidden"
              />
              {query && (
                <button
                  type="button"
                  aria-label={t('filter.clear')}
                  className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center text-secondary"
                  onClick={() => setQuery('')}
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            {addButton}
            <button
              type="button"
              aria-label={t('pantry.clearTitle')}
              title={t('pantry.clearTitle')}
              className="mf-outline flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-secondary"
              onClick={() => setClearing(true)}
            >
              <Ellipsis className="h-[18px] w-[18px]" />
            </button>
          </div>

          {urgent.length > 0 && !query && (
            <div className="mb-5 flex items-start gap-3 rounded-[22px] bg-[var(--mf-warn-bg)] px-4 py-3">
              <AlarmClock className="mt-0.5 h-[18px] w-[18px] shrink-0 text-[var(--mf-warn-icon)]" />
              <div className="min-w-0 text-sm">
                <p className="font-semibold text-[var(--mf-warn-ink)]">
                  {t('pantry.urgentTitle', { n: urgent.length })}
                </p>
                <p className="mt-0.5 text-[var(--mf-warn-ink)]/85">
                  {urgent.map((i) => i.name).join(t('common.listSep'))}
                  {' · '}
                  {t('pantry.urgentHint')}
                </p>
              </div>
            </div>
          )}

          {PANTRY_LOCATIONS.map((loc) => {
            const list = filtered.filter((i) => i.location === loc)
            if (list.length === 0) return null
            const Icon = LOC_ICON[loc]
            return (
              <section key={loc} className="mb-6">
                <div className="mb-2 flex items-center justify-between">
                  <h2 className="flex items-center gap-1.5 text-[15px] font-semibold text-ink">
                    <Icon className="h-4 w-4 text-accent" />
                    {t(`pantry.loc.${loc}`)}
                    <span className="text-sm font-normal text-secondary">
                      {list.length}
                    </span>
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(null)
                      setAdding(loc)
                    }}
                    aria-label={t('pantry.add')}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-accent active:bg-tint"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
                <List>
                  {list.map((item) => (
                    <PantryRow
                      key={item.id}
                      item={item}
                      today={today}
                      qty={overrides.get(item.id) ?? item.quantity}
                      edit={edit}
                      bump={bump}
                      flush={flush}
                    />
                  ))}
                </List>
              </section>
            )
          })}

          {filtered.length === 0 && (
            <p className="mf-inset rounded-2xl p-5 text-center text-sm text-secondary">
              {t('pantry.noMatch')}
            </p>
          )}
        </>
      )}

      {clearing && (
        <PantryClearDialog
          items={items.map((item) => ({
            ...item,
            quantity: overrides.get(item.id) ?? item.quantity,
          }))}
          today={today}
          flush={flushBeforeClear}
          onClose={() => setClearing(false)}
        />
      )}

      {(editing || adding) && (
        <PantryForm
          key={editing?.id ?? `new-${adding}`}
          item={
            editing
              ? {
                  ...editing,
                  quantity: overrides.get(editing.id) ?? editing.quantity,
                }
              : null
          }
          defaultLocation={adding ?? 'fridge'}
          today={today}
          open
          onOpenChange={(o) => {
            if (!o) {
              setEditingId(null)
              setAdding(null)
            }
          }}
        />
      )}
    </>
  )
}
