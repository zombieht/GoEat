'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import {
  ChefHat,
  ChevronRight,
  Flame,
  History,
  Sprout,
  Trophy,
  UtensilsCrossed,
} from 'lucide-react'
import { ContributionHeatmap } from '@/components/contribution-heatmap'
import { DishThumb } from '@/components/dishes/dish-thumb'
import { useT } from '@/components/i18n-provider'
import { Avatar } from '@/components/ui/avatar'
import { EmptyState } from '@/components/ui/empty-state'
import { Segmented } from '@/components/ui/segmented'
import type {
  MemberContribution,
  NostalgicDish,
  WallData,
  WallDishStat,
  WallMealEntry,
} from '@/lib/contributions'
import { heatmapDays } from '@/lib/heatmap'

type Range = 'month' | 'all'
type Metric = 'cook' | 'order'

function DayMenu({
  date,
  meals,
  cookId,
}: {
  date: string
  meals: WallMealEntry[]
  cookId?: string
}) {
  const t = useT()
  const own = cookId ? meals.filter((meal) => meal.cookId === cookId) : []
  return (
    <div
      aria-live="polite"
      className="mf-inset mt-3 space-y-2 p-3 text-sm motion-safe:animate-[mf-fade-in_180ms_ease-out]"
    >
      {!meals.length && (
        <p className="text-secondary">{t('wall.dayEmpty', { date })}</p>
      )}
      {(own.length ? own : meals).map((meal) => (
        <Link
          key={meal.id}
          href={`/meals/${meal.id}`}
          className="flex items-center gap-2 py-1 hover:text-accent"
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2">
              <strong>
                {t(`meal.${meal.mealType}`)}
                {meal.title && ' · ' + meal.title}
              </strong>
              {meal.avgRating !== null && (
                <span className="text-xs text-amber-700 dark:text-amber-300">
                  {t('wall.rating', { score: meal.avgRating.toFixed(1) })}
                </span>
              )}
            </div>
            {meal.cookName && (
              <p className="text-xs text-secondary">
                {t('wall.dayCook', { name: meal.cookName })}
              </p>
            )}
            {meal.dishes.length > 0 && (
              <p className="mt-1 break-words">{meal.dishes.join(' · ')}</p>
            )}
          </div>
          <ChevronRight className="size-4 shrink-0 text-secondary" />
        </Link>
      ))}
    </div>
  )
}

function MemberCard({
  member,
  days,
  month,
  metric,
  mealsByDate,
}: {
  member: MemberContribution
  days: string[]
  month: boolean
  metric: Metric
  mealsByDate: WallData['mealsByDate']
}) {
  const t = useT()
  const [date, setDate] = useState<string | null>(null)
  const rating = month ? member.monthAvgRating : member.avgRating
  const counts = metric === 'cook' ? member.cookByDate : member.orderByDate
  return (
    <article className="mf-raised min-w-0 p-4">
      <div className="mb-4 flex items-center gap-3">
        <Avatar
          name={member.name}
          src={member.avatarPath ? `/api/uploads/${member.avatarPath}` : null}
          size={42}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate font-semibold text-ink">{member.name}</h2>
            {rating !== null && (
              <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-xs font-medium text-amber-800 dark:text-amber-300">
                {t('wall.rating', { score: rating.toFixed(1) })}
                {!month &&
                  member.fiveStarCount > 0 &&
                  ' · ' + t('wall.fiveStars', { n: member.fiveStarCount })}
              </span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-secondary">
            <span className="inline-flex items-center gap-1">
              <ChefHat className="size-3.5 text-accent" />
              {t('wall.cook', {
                n: month ? member.monthCookTotal : member.cookTotal,
              })}
            </span>
            <span className="inline-flex items-center gap-1">
              <UtensilsCrossed className="size-3.5" />
              {t('wall.order', {
                n: month ? member.monthOrderTotal : member.orderTotal,
              })}
            </span>
            {member.streak > 0 && (
              <span className="inline-flex items-center gap-1 text-orange-700 dark:text-orange-300">
                <Flame className="size-3.5" />
                {t('wall.streak', { n: member.streak })}
              </span>
            )}
          </div>
        </div>
      </div>
      <ContributionHeatmap
        days={days}
        counts={days.map((day) => counts[day] ?? 0)}
        label={t(metric === 'cook' ? 'wall.cookLabel' : 'wall.orderLabel')}
        selectedDate={date}
        onSelectDay={setDate}
      />
      {date && (
        <DayMenu
          date={date}
          meals={mealsByDate[date] ?? []}
          cookId={metric === 'cook' ? member.id : undefined}
        />
      )}
    </article>
  )
}

function DishList({
  dishes,
  title,
  nostalgic = false,
}: {
  dishes: (WallDishStat | NostalgicDish)[]
  title: string
  nostalgic?: boolean
}) {
  const t = useT()
  if (!dishes.length) return null
  return (
    <section className="mf-raised p-4">
      <h2 className="flex items-center gap-2 font-semibold text-ink">
        {nostalgic ? (
          <History className="size-4 text-accent" />
        ) : (
          <Trophy className="size-4 text-amber-600" />
        )}
        {title}
      </h2>
      {nostalgic && (
        <p className="mt-1 text-xs text-secondary">{t('wall.nostalgicDesc')}</p>
      )}
      <ol className="mt-2">
        {dishes.map((dish, index) => (
          <li key={dish.id}>
            <Link
              href={`/dishes?q=${encodeURIComponent(dish.name)}`}
              className="flex items-center gap-3 py-2 text-sm hover:text-accent"
            >
              {!nostalgic && (
                <span className="w-4 text-center font-semibold tabular-nums text-accent">
                  {index + 1}
                </span>
              )}
              <DishThumb
                name={dish.name}
                imagePath={dish.imagePath}
                tags={null}
                sizes="40px"
                className="size-10 shrink-0 rounded-xl"
                emojiClassName="text-xl"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{dish.name}</p>
                <p className="text-xs text-secondary">
                  {'daysSince' in dish &&
                    t('wall.daysAgo', { n: dish.daysSince }) + ' · '}
                  {t('wall.topCount', { n: dish.count })}
                </p>
              </div>
              <ChevronRight className="size-4 text-secondary" />
            </Link>
          </li>
        ))}
      </ol>
    </section>
  )
}

export function WallDashboard({ data }: { data: WallData }) {
  const t = useT()
  const { today, weeks, members, summary, mealsByDate } = data
  const days = useMemo(() => heatmapDays(today, weeks), [today, weeks])
  const hasMonth =
    summary.monthMealsTotal ||
    summary.monthDishesTotal ||
    members.some((m) => m.monthCookTotal || m.monthOrderTotal)
  const [range, setRange] = useState<Range>(hasMonth ? 'month' : 'all')
  const [metric, setMetric] = useState<Metric>('cook')
  const month = range === 'month'
  const ranked = [...members].sort((a, b) =>
    month
      ? b.monthCookTotal - a.monthCookTotal ||
        b.monthOrderTotal - a.monthOrderTotal
      : b.cookTotal - a.cookTotal || b.orderTotal - a.orderTotal,
  )

  if (!summary.mealsTotal && !summary.dishesTotal) {
    return (
      <EmptyState
        icon={<Sprout />}
        title={t('wall.emptyTitle')}
        description={t('wall.emptyDesc')}
      />
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented<Range>
          value={range}
          onChange={setRange}
          options={[
            { value: 'month', label: t('wall.rangeMonth') },
            { value: 'all', label: t('wall.rangeAll') },
          ]}
          className="min-w-36 whitespace-nowrap"
        />
        <div className="flex text-sm">
          {(['cook', 'order'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={metric === value}
              onClick={() => setMetric(value)}
              className="rounded-full px-3 py-2 text-secondary aria-pressed:bg-trough aria-pressed:font-semibold aria-pressed:text-accent"
            >
              {t(value === 'cook' ? 'wall.cookLabel' : 'wall.orderLabel')}
            </button>
          ))}
        </div>
      </div>
      <div className="mf-raised px-4 py-3">
        <p className="text-sm font-semibold text-ink">
          {t(month ? 'wall.summaryMonthMeals' : 'wall.summaryMeals', {
            n: month ? summary.monthMealsTotal : summary.mealsTotal,
          })}
          {' · '}
          {t('wall.summaryDishes', {
            n: month ? summary.monthDishesTotal : summary.dishesTotal,
          })}
        </p>
        <p className="mt-1 text-xs text-secondary">{t('wall.tapCellHint')}</p>
      </div>
      {ranked.map((member) => (
        <MemberCard
          key={member.id}
          member={member}
          month={month}
          metric={metric}
          days={days}
          mealsByDate={mealsByDate}
        />
      ))}
      <div className="flex items-center justify-end gap-1.5 pr-1 text-xs text-secondary">
        {t('wall.less')}
        {[0, 0.42, 0.62, 0.82, 1].map((alpha) => (
          <span
            key={alpha}
            className="size-[11px] rounded-[3px]"
            style={{
              background: alpha
                ? `rgb(var(--mf-accent-soft) / ${alpha})`
                : 'var(--mf-trough)',
            }}
          />
        ))}
        {t('wall.more')}
      </div>
      <DishList
        dishes={month ? data.monthTopDishes : data.topDishes}
        title={t(month ? 'wall.topMonthTitle' : 'wall.topTitle')}
      />
      <DishList
        dishes={data.nostalgicDishes}
        title={t('wall.nostalgicTitle')}
        nostalgic
      />
    </div>
  )
}
