import { desc, eq, ne } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { dishes, orders, users, meals as mealTable } from '@/lib/db/schema'
import { MealIdeas } from '@/components/meal-ideas'
import { Avatar } from '@/components/ui/avatar'
import { RestoreTab } from '@/components/tab-memory'
import { cachedView } from '@/lib/view-cache'
import { LiveSync } from '@/components/live-sync'
import { pageRevision } from '@/lib/sync-server'
import {
  CalendarDays,
  MessagesSquare,
  Plus,
  UtensilsCrossed,
  ArrowRight,
  AlarmClock,
  ChevronRight,
} from 'lucide-react'
import Link from 'next/link'
import { requireUser, listMembers } from '@/lib/auth/user'
import { getSettings } from '@/lib/settings'
import { listMealsBetween, mealSummaries } from '@/lib/meals'
import { dayjs, todayLocal, fmtTime, fmtDateLabel, nowSec } from '@/lib/time'
import { getLocale, getT } from '@/lib/i18n/server'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { MealCard } from '@/components/meals/meal-card'
import { CreateMealDialog } from '@/components/meals/create-meal-dialog'
import { listPantry } from '@/lib/services/pantry'
import { homeMealAction, URGENT_WINDOW_SECONDS } from '@/lib/meal-experience'
import { expiryState } from '@/lib/pantry'

export const dynamic = 'force-dynamic'

export default async function HomePage() {
  const me = await requireUser()
  const version = pageRevision('home')
  const dishVersion = pageRevision('dishes')
  const t = await getT()
  const s = getSettings()
  const tz = s.timezone
  const today = todayLocal(tz)
  const tomorrow = dayjs(today).add(1, 'day').format('YYYY-MM-DD')

  // 临近的饭局：最近 3 天（含今天）的未完成饭局 + 今天已完成的饭局
  const in3days = dayjs(today).add(2, 'day').format('YYYY-MM-DD')
  const { upcomingMeals, summaries, members, expiring, dailyIdeas, activity } =
    cachedView(JSON.stringify(['home', me.id, today]), version, () => {
      const meals = listMealsBetween(today, in3days)
      const upcomingMeals = meals
        .filter((m) => {
          if (m.status === 'cancelled') return false
          if (
            (m.status === 'ordering' || m.status === 'cooking') &&
            m.date >= today &&
            m.date <= in3days
          )
            return true
          if (m.status === 'done' && m.date === today) return true
          return false
        })
        .sort(
          (a, b) =>
            (a.status === 'done' ? 1 : 0) - (b.status === 'done' ? 1 : 0) ||
            a.diningTime - b.diningTime,
        )

      const summaries = mealSummaries(
        upcomingMeals.map((m) => m.id),
        me.id,
      )
      const members = new Map(listMembers().map((m) => [m.id, m.name]))
      // 冰箱里快过期的：首页提醒一下，点菜时可用「随便来点 → 智能」优先用掉
      const expiring = listPantry().filter((i) => {
        if (i.quantity === 0) return false
        const st = expiryState(i.expiresOn, today).state
        return st === 'soon' || st === 'expired'
      })

      const ideas = db
        .select({
          id: dishes.id,
          name: dishes.name,
          imagePath: dishes.imagePath,
          tags: dishes.tags,
        })
        .from(dishes)
        .where(eq(dishes.status, 'active'))
        .orderBy(desc(dishes.createdAt))
        .limit(24)
        .all()
      // 每天轮换首组，避免服务器渲染与客户端首次显示的菜品不同。
      const offset =
        (dayjs(today).date() % Math.max(1, Math.ceil(ideas.length / 4))) * 4
      const dailyIdeas = [...ideas.slice(offset), ...ideas.slice(0, offset)]
      const activity = db
        .select({
          id: orders.id,
          meal: orders.mealId,
          name: users.name,
          avatar: users.avatarPath,
          dish: dishes.name,
          at: orders.createdAt,
        })
        .from(orders)
        .innerJoin(users, eq(orders.userId, users.id))
        .innerJoin(dishes, eq(orders.dishId, dishes.id))
        .innerJoin(mealTable, eq(orders.mealId, mealTable.id))
        .where(ne(mealTable.status, 'cancelled'))
        .orderBy(desc(orders.createdAt))
        .limit(3)
        .all()
      return {
        upcomingMeals,
        summaries,
        members,
        expiring,
        dailyIdeas,
        activity,
      }
    })
  const zh = (await getLocale()) === 'zh'
  const hour = dayjs().tz(tz).hour()
  const greeting = t(
    hour < 12 ? 'home.morning' : hour < 18 ? 'home.afternoon' : 'home.evening',
  )
  const now = nowSec()
  const todayMeals = upcomingMeals.filter((meal) => meal.date === today)
  const actions = todayMeals.map((meal) => ({
    meal,
    action: homeMealAction(meal, me.id, summaries.get(meal.id)?.mine ?? 0, now),
  }))
  const featured =
    actions.find(
      ({ meal, action }) => action === 'cook' && meal.status === 'cooking',
    ) ??
    actions.find(({ action }) => action === 'urgent') ??
    actions.find(({ action }) => action === 'order') ??
    actions.find(({ action }) => action !== null)
  const nextMeal = featured?.meal
  const showMenu = featured?.action === 'cook' || featured?.action === 'menu'
  const nextSummary = nextMeal && summaries.get(nextMeal.id)
  const planTomorrow =
    todayMeals.length > 0 && todayMeals.every((m) => m.status === 'done')
  const displayMeals = nextMeal
    ? [nextMeal, ...upcomingMeals.filter((m) => m.id !== nextMeal.id)]
    : upcomingMeals
  const nextChange = upcomingMeals
    .filter((meal) => meal.status === 'ordering')
    .flatMap((meal) => [
      meal.orderDeadline - URGENT_WINDOW_SECONDS,
      meal.orderDeadline,
    ])
    .concat(dayjs.tz(tomorrow, tz).unix())
    .filter((time) => time > now)
    .sort((a, b) => a - b)[0]
  const openMeals = upcomingMeals
    .filter((m) => m.status === 'ordering' && m.orderDeadline > now)
    .map((m) => ({
      id: m.id,
      label: [
        fmtDateLabel(m.date, tz, t),
        m.title || t('meal.' + m.mealType),
        fmtTime(m.diningTime, tz),
      ].join(' · '),
    }))
  return (
    <>
      <link
        rel="preload"
        as="image"
        href="/thumbnails/family.webp"
        media="(max-width: 700px)"
        fetchPriority="high"
      />
      <link
        rel="preload"
        as="image"
        href="/thumbnails/family-desktop.webp"
        media="(min-width: 701px)"
        fetchPriority="high"
      />
      <RestoreTab />
      <LiveSync view="home" version={version} deadline={nextChange} />
      <section className="family-banner">
        <p className="flex items-center gap-2 text-sm font-medium">
          <CalendarDays size={16} />
          {dayjs(today).format(zh ? 'M月D日' : 'MM/DD')} ·{' '}
          <span className="truncate">{s.familyName}</span>
        </p>
        <h1>
          {greeting}
          {zh ? '，' : ', '}
          {me.name}
          {zh ? '！' : '!'}
        </h1>
        <p>
          {nextMeal
            ? [
                nextMeal.title || t('meal.' + nextMeal.mealType),
                fmtTime(nextMeal.diningTime, tz),
                featured.action === 'urgent'
                  ? t('home.closes', {
                      time: fmtTime(nextMeal.orderDeadline, tz),
                    })
                  : nextSummary?.dishCount
                    ? t('detail.summary', {
                        p: nextSummary.participants,
                        d: nextSummary.dishCount,
                      })
                    : t('mealcard.noOrders'),
              ].join(' · ')
            : t('home.sub', { family: s.familyName }).split('·').pop()?.trim()}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2 sm:mt-5">
          {nextMeal && (
            <Button asChild className="rounded-full px-4">
              <Link href={'/meals/' + nextMeal.id + (showMenu ? '#who' : '')}>
                {showMenu
                  ? t('home.menu')
                  : t('home.orderMeal', {
                      meal: t('meal.' + nextMeal.mealType),
                    })}
                <ArrowRight size={17} />
              </Link>
            </Button>
          )}
          <CreateMealDialog
            today={today}
            tomorrow={tomorrow}
            planTomorrow={planTomorrow}
          >
            <Button
              variant={nextMeal ? 'ghost' : 'primary'}
              className={
                nextMeal ? 'px-3 text-inherit hover:text-inherit' : 'px-3'
              }
            >
              <Plus size={18} />
              {t(planTomorrow ? 'home.planTomorrow' : 'home.openMeal')}
            </Button>
          </CreateMealDialog>
        </div>
      </section>

      {expiring.length > 0 && (
        <Link
          href="/pantry"
          className="mf-pressable mb-6 flex items-center gap-3 rounded-[22px] bg-[var(--mf-warn-bg)] px-4 py-3"
        >
          <AlarmClock className="h-[18px] w-[18px] shrink-0 text-[var(--mf-warn-icon)]" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-[var(--mf-warn-ink)]">
              {t('pantry.urgentTitle', { n: expiring.length })}
            </span>
            <span className="block truncate text-xs text-[var(--mf-warn-ink)]/85">
              {expiring.map((i) => i.name).join(t('common.listSep'))}
            </span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-[var(--mf-warn-ink)]/60" />
        </Link>
      )}

      <div className={dailyIdeas.length ? 'home-columns' : ''}>
        <div>
          <div className="home-title">
            <h2>
              <UtensilsCrossed />
              {t('home.upcoming')}
            </h2>
            <Link href="/meals">
              {t('home.viewAll')}
              <ArrowRight size={16} />
            </Link>
          </div>
          {upcomingMeals.length === 0 ? (
            <Card className="flex flex-col items-center gap-3 py-8 text-center">
              <UtensilsCrossed className="relative h-8 w-8 text-secondary/50" />
              <p className="relative text-sm text-secondary">
                {t('home.emptyUpcoming')}
              </p>
              <CreateMealDialog today={today} tomorrow={tomorrow}>
                <Button size="sm" className="relative">
                  <Plus className="h-4 w-4" />
                  {t('home.openMeal')}
                </Button>
              </CreateMealDialog>
            </Card>
          ) : (
            <div className="space-y-3">
              {displayMeals.map((m) => (
                <MealCard
                  key={m.id}
                  meal={m}
                  tz={tz}
                  cookName={m.cookId ? members.get(m.cookId) : null}
                  summary={summaries.get(m.id)}
                />
              ))}
            </div>
          )}

          {activity.length > 0 && (
            <section className="mt-7">
              <div className="home-title">
                <h2>
                  <MessagesSquare />
                  {t('home.activity')}
                </h2>
              </div>
              <div className="mf-raised divide-y divide-secondary/10 px-4">
                {activity.map((a) => (
                  <Link
                    key={a.id}
                    prefetch={false}
                    href={'/meals/' + a.meal}
                    className="flex items-center gap-3 py-3 text-sm"
                  >
                    <Avatar
                      name={a.name}
                      src={a.avatar ? '/api/uploads/' + a.avatar : null}
                      size={30}
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {a.name}{' '}
                      <span className="text-secondary">
                        {t('home.ordered')}
                      </span>{' '}
                      <strong>{a.dish}</strong>
                    </span>
                    <span className="text-xs text-secondary">
                      {dayjs.unix(a.at).tz(tz).format('MM/DD HH:mm')}
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>
        <MealIdeas
          ideas={dailyIdeas}
          meals={openMeals}
          dishVersion={dishVersion}
        />
      </div>
    </>
  )
}
