import Image from 'next/image'
import Link from 'next/link'
import { Clock, Users, ChefHat, ChevronRight } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { fmtTime, fmtDateLabel, nowSec } from '@/lib/time'
import { getT } from '@/lib/i18n/server'
import { cn } from '@/lib/utils'
import type { Meal } from '@/lib/db/schema'
import type { MealSummary } from '@/lib/meals'

export const STATUS_META: Record<
  Meal['status'],
  {
    labelKey: string
    tone: 'accent' | 'warn' | 'neutral' | 'danger'
    tile: string
  }
> = {
  ordering: { labelKey: 'status.ordering', tone: 'accent', tile: 'bg-tint' },
  cooking: {
    labelKey: 'status.cooking',
    tone: 'warn',
    tile: '[background:rgba(224,161,58,0.18)]',
  },
  done: { labelKey: 'status.done', tone: 'neutral', tile: 'bg-trough' },
  cancelled: {
    labelKey: 'status.cancelled',
    tone: 'danger',
    tile: 'bg-[rgb(217,83,79,0.12)]',
  },
}

/** 进行中饭局的卡片：突出「我该做什么」——还没点就提示去点 */
export async function MealCard({
  meal,
  cookName,
  summary,
  tz,
}: {
  meal: Meal
  cookName?: string | null
  summary?: MealSummary
  tz: string
}) {
  const t = await getT()
  const status = STATUS_META[meal.status]
  const open = meal.status === 'ordering' && nowSec() < meal.orderDeadline
  const mine = summary?.mine ?? 0
  const dishLine =
    summary && summary.topDishes.length > 0
      ? summary.dishCount > summary.topDishes.length
        ? t('mealcard.dishesMore', {
            names: summary.topDishes.slice(0, 3).join(t('common.listSep')),
            n: summary.dishCount,
          })
        : summary.topDishes.join(t('common.listSep'))
      : null

  return (
    <Link
      href={`/meals/${meal.id}`}
      className="mf-raised mf-pressable block p-3.5"
    >
      <div className="flex items-center gap-3.5">
        <Image
          alt=""
          src={'/kitchen/' + meal.mealType + '.webp'}
          width={88}
          height={88}
          className="w-14 shrink-0 rounded-2xl sm:w-20"
        />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="min-w-0 truncate font-semibold tracking-title text-ink">
              {meal.title || t('meal.' + meal.mealType)}
            </span>
            <Badge tone={status.tone}>
              {t(
                meal.status === 'ordering' && !open
                  ? 'deadline.ended'
                  : status.labelKey,
              )}
            </Badge>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-secondary">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              {fmtDateLabel(meal.date, tz, t)} {fmtTime(meal.diningTime, tz)}
            </span>
            {summary && summary.participants > 0 && (
              <span className="inline-flex items-center gap-1">
                <Users className="h-3.5 w-3.5" />
                {t('mealcard.people', { n: summary.participants })}
              </span>
            )}
            {cookName && (
              <span className="inline-flex items-center gap-1 text-accent">
                <ChefHat className="h-3.5 w-3.5" />
                {cookName}
              </span>
            )}
          </div>
          <p className="mt-1.5 truncate text-xs text-secondary">
            {mine > 0 && (
              <span className="mr-2 text-accent">
                {t('mealcard.mine', { n: mine })}
              </span>
            )}
            {dishLine || t('mealcard.noOrders')}
          </p>
        </div>
        <span
          className={cn(
            'flex shrink-0 items-center gap-1 text-sm font-semibold',
            open
              ? 'rounded-full bg-tint px-3 py-2 text-accent'
              : 'text-secondary',
          )}
        >
          {open && t('home.go')}
          <ChevronRight size={16} />
        </span>
      </div>
    </Link>
  )
}
