'use server'

import { listMembers, requireUser } from '@/lib/auth/user'
import { getT } from '@/lib/i18n/server'
import {
  HISTORY_SIZE,
  historyPage,
  type HistoryCursor,
} from '@/lib/meal-history'
import { listHistoryMeals, mealSummaries } from '@/lib/meals'
import { getSettings } from '@/lib/settings'
import { pageRevision } from '@/lib/sync-server'

export async function loadHistory(
  before: HistoryCursor,
  includeEmpty: boolean,
  version: string,
) {
  const me = await requireUser()
  if (
    !Number.isSafeInteger(before?.diningTime) ||
    typeof before.id !== 'string' ||
    !before.id ||
    before.id.length > 128 ||
    typeof includeEmpty !== 'boolean'
  ) {
    throw Error('Invalid history cursor')
  }
  const t = await getT()
  if (pageRevision('history') !== version) return null
  const history = listHistoryMeals({
    before,
    includeEmpty,
    limit: HISTORY_SIZE,
  })
  const members = new Map(
    listMembers().map((member) => [member.id, member.name]),
  )
  const summaries = mealSummaries(
    history.items.map((meal) => meal.id),
    me.id,
  )
  return historyPage(history, members, summaries, getSettings().timezone, t)
}
