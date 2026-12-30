import { cookies } from 'next/headers'
import Image from 'next/image'
import { dishPreferences } from '@/lib/preferences'
import { DishPreferences } from '@/components/dishes/preferences'
import { getCatalog } from '@/lib/catalog-server'
import { PICKER_VIEW_COOKIE, parseViewMode } from '@/lib/view-mode'
import { LiveSync } from '@/components/live-sync'
import { pageRevision } from '@/lib/sync-server'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import {
  ShoppingBasket,
  ChevronLeft,
  Clock,
  Timer,
  ChefHat,
} from 'lucide-react'
import { requireUser } from '@/lib/auth/user'
import { getSettings } from '@/lib/settings'
import { reopenDeadline } from '@/lib/meal-experience'
import { getMealDetail } from '@/lib/meals'
import { canRemoveDishForAll } from '@/lib/order-groups'
import { fmtTime, fmtDateLabel, deadlineText, nowSec } from '@/lib/time'
import { getT } from '@/lib/i18n/server'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { STATUS_META } from '@/components/meals/meal-card'
import { CookButton, MealManage } from '@/components/meals/meal-controls'
import { OrderPanel } from '@/components/meals/order-panel'
import { orderSummary } from '@/lib/order-summary'
import { ReviewSection } from '@/components/meals/review-section'

export const dynamic = 'force-dynamic'

export default async function MealDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const me = await requireUser()
  const version = pageRevision('detail')
  const dishVersion = pageRevision('dishes')
  const detail = getMealDetail(id)
  if (!detail) notFound()
  const { meal, cook, reviews } = detail
  const { timezone: tz, shoppingEnabled } = getSettings()
  const t = await getT()

  const isCook = meal.cookId === me.id
  const canManage = me.isAdmin || meal.createdBy === me.id || isCook
  const canDelete = me.isAdmin || meal.createdBy === me.id
  const now = nowSec()
  const orderingOpen = meal.status === 'ordering' && now < meal.orderDeadline
  const reopenAt = reopenDeadline(meal, now)
  const refreshAt =
    reopenAt && meal.orderDeadline > now ? reopenAt : meal.diningTime
  const reopenTime =
    reopenAt === null
      ? undefined
      : meal.orderDeadline <= now && reopenAt < meal.diningTime
        ? t('controls.extraTime')
        : t('controls.until', { time: fmtTime(reopenAt, tz) })

  const activeDishes = orderingOpen ? getCatalog() : null
  const pickerMode = orderingOpen
    ? parseViewMode((await cookies()).get(PICKER_VIEW_COOKIE)?.value)
    : undefined
  const summary = orderSummary(detail, me.id, tz, t, version)
  const status = STATUS_META[meal.status]

  return (
    <>
      {!orderingOpen && (
        <LiveSync
          view="detail"
          version={version}
          deadline={reopenAt ? refreshAt : undefined}
        />
      )}
      <div className="meal-toolbar mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/meals"
          className="-ml-1 inline-flex items-center text-secondary"
        >
          <ChevronLeft className="h-5 w-5" />
          {t('nav.meals')}
        </Link>
        {shoppingEnabled && meal.status !== 'cancelled' && (
          <Link
            href={`/meals/${encodeURIComponent(id)}/shopping`}
            prefetch={false}
            className="mf-tonal flex min-h-9 items-center gap-1.5 px-3 text-sm font-semibold text-accent"
          >
            <ShoppingBasket size={18} />
            {t('shopping.title')}
          </Link>
        )}
        <Badge tone={status.tone}>
          {t(
            meal.status === 'ordering' && !orderingOpen
              ? 'deadline.ended'
              : status.labelKey,
          )}
        </Badge>
      </div>

      {/* 信息卡：吃什么时候 + 谁掌勺（认领按钮就在旁边） */}
      <div className="meal-head mf-raised mb-5 p-4">
        <div className="flex items-center gap-3">
          <Image
            src={'/kitchen/' + meal.mealType + '.webp'}
            alt=""
            width={76}
            height={76}
            className="rounded-xl"
          />
          <div className="min-w-0">
            <h1 className="tracking-title truncate text-xl font-bold text-ink">
              {meal.title ||
                `${fmtDateLabel(meal.date, tz, t)} ${t('meal.' + meal.mealType)}`}
            </h1>
            <p className="mt-0.5 inline-flex items-center gap-1 text-sm text-secondary">
              <Clock className="h-4 w-4" />
              {t('detail.eatAt', {
                date: fmtDateLabel(meal.date, tz, t),
                time: fmtTime(meal.diningTime, tz),
              })}
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-3 border-t border-[var(--mf-border)] pt-3.5 text-sm">
          <div className="meal-deadline flex items-center gap-2 text-secondary">
            <Timer className="h-4 w-4 shrink-0" />
            {meal.status === 'ordering'
              ? deadlineText(meal.orderDeadline, tz, t)
              : meal.status === 'cancelled'
                ? t('detail.orderCancelled')
                : t('detail.orderEnded')}
          </div>
          <div className="flex min-h-9 items-center gap-2">
            <ChefHat className="h-4 w-4 shrink-0 text-accent" />
            {cook ? (
              <span className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-ink">
                <Avatar
                  name={cook.name}
                  src={
                    cook.avatarPath ? `/api/uploads/${cook.avatarPath}` : null
                  }
                  size={22}
                />
                <span className="truncate">
                  {t('detail.cook', { name: cook.name })}
                </span>
              </span>
            ) : (
              <span className="flex-1 text-secondary">
                {t('detail.noCook')}
              </span>
            )}
            <CookButton meal={meal} isCook={isCook} hasCook={Boolean(cook)} />
          </div>
        </div>
      </div>

      <DishPreferences
        initial={
          orderingOpen
            ? dishPreferences(me.id)
            : { asOf: 0, saved: [], frequent: [] }
        }
      >
        <OrderPanel
          key={meal.id}
          meal={meal}
          deadlineTime={fmtTime(meal.orderDeadline, tz)}
          meName={me.name}
          canManage={canManage}
          canRemoveAll={canRemoveDishForAll(me, meal.cookId)}
          orderingOpen={orderingOpen}
          initial={summary}
          activeDishes={activeDishes}
          initialPickerMode={pickerMode}
          dishVersion={dishVersion}
        >
          {meal.status === 'done' && (
            <ReviewSection mealId={meal.id} reviews={reviews} meId={me.id} />
          )}

          <MealManage
            meal={meal}
            canManage={canManage}
            canDelete={canDelete}
            reopenTime={reopenTime}
          />
        </OrderPanel>
      </DishPreferences>
    </>
  )
}
