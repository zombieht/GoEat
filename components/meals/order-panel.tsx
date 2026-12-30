'use client'

import { useState, useRef, useCallback, useMemo, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronRight, Users } from 'lucide-react'
import { useT } from '@/components/i18n-provider'
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog'
import { LiveSync } from '@/components/live-sync'
import {
  OrderPicker,
  type OptimisticOrderMap,
  type OrderPickerHandle,
} from './order-picker'
import { OrderedDishes, type OrderedDish } from './ordered-dishes'
import { StatusAction } from './meal-controls'
import { saveOrderNote } from '@/lib/actions/meals'
import { newerOrders } from '@/lib/order-batch'
import type { OrderSummary } from '@/lib/order-summary'
import type { Catalog } from '@/lib/catalog-page'
import type { ViewMode } from '@/lib/view-mode'
import type { Meal } from '@/lib/db/schema'

export function OrderPanel({
  meal,
  meName,
  deadlineTime,
  canManage,
  canRemoveAll,
  initial,
  orderingOpen,
  activeDishes,
  initialPickerMode,
  dishVersion,
  children,
}: {
  meal: Meal
  meName: string
  deadlineTime: string
  canManage: boolean
  canRemoveAll: boolean
  initial: OrderSummary
  orderingOpen: boolean
  activeDishes: Catalog | null
  initialPickerMode?: ViewMode
  dishVersion: string
  children: ReactNode
}) {
  const { id: mealId, mealType, orderDeadline: deadline } = meal
  const pickerRef = useRef<OrderPickerHandle>(null)
  const t = useT()
  const sep = t('common.listSep')
  const router = useRouter()
  const [update, setUpdate] = useState<OrderSummary | null>(null)
  const [optimistic, setOptimistic] = useState<OptimisticOrderMap>({})
  const current = newerOrders(initial, update)
  const {
    mine,
    recentDishIds,
    groups: serverGroups,
    participantCount: serverParticipantCount,
  } = current

  // 将本地乐观勾选同步到计数、底部悬浮条与右侧清单，避免等待 200ms 批量请求期间出现不同步。
  const effectiveMine = useMemo(() => {
    const next: Record<string, number> = { ...mine }
    for (const [id, entry] of Object.entries(optimistic)) {
      if (entry.quantity > 0) next[id] = entry.quantity
      else delete next[id]
    }
    return next
  }, [mine, optimistic])

  const myPickedCount = Object.keys(effectiveMine).length
  const hadMine = Object.values(mine).some((n) => n > 0)
  const hasMine = myPickedCount > 0
  const participantCount =
    !hadMine && hasMine
      ? serverParticipantCount + 1
      : hadMine && !hasMine
        ? Math.max(0, serverParticipantCount - 1)
        : serverParticipantCount

  const dishGroups = useMemo<OrderedDish[]>(() => {
    const existing = new Set<string>()
    const list: OrderedDish[] = []
    for (const g of serverGroups) {
      existing.add(g.dishId)
      const opt = optimistic[g.dishId]
      if (opt && opt.quantity === 0 && !g.hasOthers) continue
      list.push(g)
    }
    for (const [id, entry] of Object.entries(optimistic)) {
      if (entry.quantity > 0 && !existing.has(id) && entry.dish) {
        list.push({
          dishId: id,
          name: entry.dish.name,
          image: entry.dish.imagePath,
          tags: entry.dish.tags,
          description: entry.dish.description,
          hasInstructions: entry.dish.hasInstructions,
          who: meName,
          hasOthers: false,
          pantry: [],
        })
      }
    }
    return list
  }, [serverGroups, optimistic, meName])
  const apply = useCallback(
    (next: OrderSummary) => {
      if (next.context !== initial.context) router.refresh()
      else
        setUpdate((previous) =>
          newerOrders(newerOrders(initial, previous), next),
        )
    },
    [initial, router],
  )
  const sync = useCallback(async () => {
    try {
      const response = await fetch(
        '/api/meals/' + encodeURIComponent(mealId) + '/orders',
        { cache: 'no-store' },
      )
      if (!response.ok) return router.refresh()
      const result = await response.json()
      apply(result.summary)
    } catch {
      router.refresh()
    }
  }, [apply, mealId, router])
  const counts = t('detail.summary', {
    p: participantCount,
    d: dishGroups.length,
  })
  const flushOrders = () => pickerRef.current?.flush() ?? Promise.resolve(true)
  const statusAction = canManage &&
    (meal.status === 'ordering' || meal.status === 'cooking') && (
      <div className="mt-4">
        <StatusAction
          meal={meal}
          canManage={canManage}
          beforeClose={flushOrders}
        />
      </div>
    )
  const summaryList =
    dishGroups.length === 0 ? (
      <div className="mf-inset rounded-2xl p-5 text-center text-sm text-secondary">
        {orderingOpen && activeDishes?.first.total
          ? t('detail.noOrdersOpen')
          : t('detail.noOrdersClosed')}
      </div>
    ) : (
      <OrderedDishes
        groups={dishGroups}
        mine={effectiveMine}
        canRemoveAll={canRemoveAll}
        dishVersion={dishVersion}
        onNote={
          orderingOpen
            ? async (dishId, note) => {
                if (!(await flushOrders())) return false
                const saved = await saveOrderNote(mealId, dishId, note)
                await sync()
                return saved
              }
            : undefined
        }
        onRemove={
          orderingOpen && activeDishes
            ? (id, scope) =>
                pickerRef.current?.remove(id, scope) ?? Promise.resolve(false)
            : undefined
        }
      />
    )
  return (
    <>
      {orderingOpen && (
        <LiveSync
          view="detail"
          version={current.version}
          deadline={deadline}
          onChange={sync}
        />
      )}
      <div className={orderingOpen ? 'order-layout' : ''}>
        {orderingOpen && activeDishes && (
          <section className="mb-7">
            {dishGroups.length > 0 && (
              <Dialog>
                <DialogTrigger asChild>
                  <button
                    type="button"
                    onClick={() => void flushOrders()}
                    className="order-jump mf-tonal mf-pressable mb-4 flex items-center gap-3 px-4 py-3 text-left"
                  >
                    <Users className="h-[18px] w-[18px] shrink-0 text-accent" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-ink">
                        {counts}
                      </span>
                      <span className="block truncate text-xs text-secondary">
                        {dishGroups
                          .slice(0, 4)
                          .map((g) => g.name)
                          .join(sep)}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-semibold text-accent">
                      {t('detail.viewMenu')}
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-secondary/60" />
                  </button>
                </DialogTrigger>
                <DialogContent
                  title={t('detail.who')}
                  aria-describedby={undefined}
                  className="max-h-[85dvh] overflow-y-auto overscroll-contain"
                >
                  <p className="mb-3 text-sm text-secondary">{counts}</p>
                  {summaryList}
                  {statusAction}
                </DialogContent>
              </Dialog>
            )}
            <h2 className="max-[960px]:sr-only mb-2 text-base font-semibold text-ink">
              {t('detail.pick')}
              {myPickedCount > 0 && (
                <span className="ml-1.5 text-sm font-normal text-accent">
                  {t('detail.picked', { n: myPickedCount })}
                </span>
              )}
            </h2>
            <OrderPicker
              mealId={mealId}
              mealType={mealType}
              deadlineTime={deadlineTime}
              catalog={activeDishes}
              initialMode={initialPickerMode}
              deadline={deadline}
              initialQty={mine}
              optimistic={optimistic}
              setOptimistic={setOptimistic}
              pickerRef={pickerRef}
              onSave={apply}
              recentDishIds={recentDishIds}
            />
          </section>
        )}

        {/* 大家点了什么（掌勺人的「要做清单」） */}
        <div className="order-summary">
          <section id="who" className="scroll-mt-4">
            <h2 className="mb-3 flex flex-wrap items-baseline gap-2 text-base font-semibold text-ink">
              {t('detail.who')}
              {participantCount > 0 && (
                <span className="text-sm font-normal text-secondary">
                  {counts}
                </span>
              )}
            </h2>
            {summaryList}
          </section>

          {statusAction}
          {children}
        </div>
      </div>
    </>
  )
}
