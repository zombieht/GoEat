import 'server-only'
import type { Meal } from './db/schema'
import type { MealSummary } from './meals'
import type { TFn } from './i18n/server'
import { MEAL_EMOJI, fmtDateLabel } from './time'

export const HISTORY_SIZE = 30
export type HistoryCursor = { diningTime: number; id: string }

function historyRow(
  meal: Meal,
  cookName: string | undefined,
  summary: MealSummary | undefined,
  tz: string,
  t: TFn,
) {
  const sep = t('common.listSep')
  const dishes =
    summary && summary.topDishes.length > 0
      ? summary.dishCount > summary.topDishes.length
        ? t('mealcard.dishesMore', {
            names: summary.topDishes.slice(0, 3).join(sep),
            n: summary.dishCount,
          })
        : summary.topDishes.join(sep)
      : t('mealcard.noOrders')
  // 掌勺人放前面：名字短，菜名列表长，截断时保住「谁做的」
  const sub = cookName
    ? `${t('mealcard.cookBy', { name: cookName })} · ${dishes}`
    : dishes

  return {
    id: meal.id,
    emoji: MEAL_EMOJI[meal.mealType],
    title:
      fmtDateLabel(meal.date, tz, t) +
      ' · ' +
      (meal.title || t('meal.' + meal.mealType)),
    sub,
    cancelled: meal.status === 'cancelled',
    rating: summary?.rating,
  }
}

export function historyPage(
  history: { items: Meal[]; hasMore: boolean },
  members: Map<string, string>,
  summaries: Map<string, MealSummary>,
  tz: string,
  t: TFn,
) {
  const last = history.items.at(-1)
  return {
    rows: history.items.map((meal) =>
      historyRow(
        meal,
        meal.cookId ? members.get(meal.cookId) : undefined,
        summaries.get(meal.id),
        tz,
        t,
      ),
    ),
    next:
      history.hasMore && last
        ? { diningTime: last.diningTime, id: last.id }
        : null,
  }
}

export type HistoryPage = ReturnType<typeof historyPage>
