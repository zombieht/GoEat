import 'server-only'
import { and, eq, gt, lte, inArray, isNotNull } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { meals, mealSchedules } from '@/lib/db/schema'
import { getSettings } from '@/lib/settings'
import { notifyMealInBackground } from '@/lib/notify/dispatch'
import { getNotifyConfig } from '@/lib/notify/settings'
import { dayjs, localDateTimeToSec, nowSec } from '@/lib/time'

// 用餐时间过后多久自动标记「已完成」
const DONE_AFTER_SEC = 4 * 3600
// 刚开的饭局不发「快截止」提醒（开局通知刚发过）
const REMIND_MIN_AGE_SEC = 10 * 60

export type TickResult = {
  created: number
  started: number
  finished: number
}

/**
 * 调度心跳：幂等创建到点的自动饭局 + 自动流转状态。
 * 可被进程内 cron 调用，也可被 /api/cron/tick 手动触发。
 */
export function tick(): TickResult {
  const tz = getSettings().timezone
  const now = nowSec()
  const today = dayjs.unix(now).tz(tz)
  const days = Array.from({ length: 4 }, (_, offset) =>
    today.add(offset, 'day'),
  )
  const dates = days.map((day) => day.format('YYYY-MM-DD'))

  // 1) 提前量最多 72 小时。一次读取四天内已建的饭局，取消后也不重复建局。
  const createdIds = db.transaction(
    (tx) => {
      const schedules = tx
        .select()
        .from(mealSchedules)
        .where(eq(mealSchedules.enabled, true))
        .all()
      if (!schedules.length) return []
      const existing = tx
        .select({ id: meals.scheduleId, date: meals.date })
        .from(meals)
        .where(and(isNotNull(meals.scheduleId), inArray(meals.date, dates)))
        .all()
      const keys = new Set(existing.map((row) => `${row.id}:${row.date}`))
      const ids: string[] = []
      for (const s of schedules) {
        for (const [offset, date] of dates.entries()) {
          if (
            !s.weekdays.includes(days[offset].day()) ||
            keys.has(`${s.id}:${date}`)
          )
            continue
          const diningSec = localDateTimeToSec(date, s.diningTime, tz)
          const createSec = diningSec - s.createLeadHours * 3600
          const deadlineSec = diningSec - s.deadlineLeadMinutes * 60
          if (now < createSec || now >= deadlineSec) continue

          const row = tx
            .insert(meals)
            .values({
              title: s.name,
              mealType: s.mealType,
              date,
              diningTime: diningSec,
              orderDeadline: deadlineSec,
              status: 'ordering',
              isAuto: true,
              scheduleId: s.id,
            })
            .onConflictDoNothing()
            .returning({ id: meals.id })
            .get()
          if (row) ids.push(row.id)
        }
      }
      return ids
    },
    { behavior: 'immediate' },
  )

  // 2) 快截止提醒（每顿只提醒一次）
  const leadSec = getNotifyConfig().deadlineMinutes * 60
  const remindIds = db
    .update(meals)
    .set({ deadlineReminded: true })
    .where(
      and(
        eq(meals.status, 'ordering'),
        eq(meals.deadlineReminded, false),
        gt(meals.orderDeadline, now),
        lte(meals.orderDeadline, now + leadSec),
        lte(meals.createdAt, now - REMIND_MIN_AGE_SEC),
      ),
    )
    .returning({ id: meals.id })
    .all()
    .map((r) => r.id)

  // 3) 点菜截止 → 做饭中
  const startedIds = db
    .update(meals)
    .set({ status: 'cooking' })
    .where(
      and(eq(meals.status, 'ordering'), lte(meals.orderDeadline, now)),
    )
    .returning({ id: meals.id, diningTime: meals.diningTime })
    .all()
  const started = startedIds.length
  // 停机期间错过的饭局（开饭时间已过）不再推「点菜结束」，否则开机会收到昨天的菜单
  const cookingNotifyIds = startedIds.filter((r) => r.diningTime > now).map((r) => r.id)

  // 4) 用餐结束 → 已完成（含错过截止仍在 ordering 的）
  const finished = db
    .update(meals)
    .set({ status: 'done' })
    .where(
      and(
        inArray(meals.status, ['ordering', 'cooking']),
        lte(meals.diningTime, now - DONE_AFTER_SEC),
      ),
    )
    .run().changes

  // 推送放在最后、且不等待：网络慢不拖住调度
  for (const id of createdIds) notifyMealInBackground('meal_created', id)
  for (const id of remindIds) notifyMealInBackground('deadline_soon', id)
  for (const id of cookingNotifyIds) notifyMealInBackground('cooking', id)

  return { created: createdIds.length, started, finished }
}

// 进程内 cron 只启动一次
const g = globalThis as unknown as { __goeatCron?: boolean }

export async function startScheduler() {
  if (g.__goeatCron) return
  g.__goeatCron = true
  const cron = (await import('node-cron')).default
  // 每 5 分钟一次
  cron.schedule('*/5 * * * *', () => {
    try {
      const r = tick()
      if (r.created || r.started || r.finished)
        console.log('[scheduler]', r)
    } catch (e) {
      console.error('[scheduler] tick failed', e)
    }
  })
  // 启动时先跑一次，补齐停机期间错过的饭局
  try {
    tick()
  } catch (e) {
    console.error('[scheduler] initial tick failed', e)
  }
  console.log('[scheduler] 已启动（每 5 分钟检查一次）')
}
