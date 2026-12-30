import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before, beforeEach } from 'node:test'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { meals, mealSchedules } from '../lib/db/schema'

const dir = mkdtempSync(join(tmpdir(), 'goeat-scheduler-'))
process.env.DATA_DIR = dir
const events: string[] = []
export function notifyMealInBackground(event: string) {
  events.push(event)
}
export const getCurrentUser = async () => ({ isAdmin: true })
export const getT = async () => (key: string) => key
export const revalidatePath = () => undefined
const stubs = new Set([
  '@/lib/notify/dispatch',
  '@/lib/auth/user',
  '@/lib/i18n/server',
  'next/cache',
])
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'server-only')
      return next('next/dist/compiled/server-only/empty.js', context)
    if (stubs.has(specifier))
      return { shortCircuit: true, url: import.meta.url }
    return next(specifier, context)
  },
})

let db: typeof import('../lib/db/client').db
let tick: typeof import('../lib/scheduler').tick
const rule = {
  id: 'lunch',
  name: '午餐',
  mealType: 'lunch' as const,
  enabled: true,
  diningTime: '12:00',
  weekdays: [0, 1, 2, 3, 4, 5, 6],
  createLeadHours: 2,
  deadlineLeadMinutes: 60,
}
before(async () => {
  db = (await import('../lib/db/client')).db
  migrate(db, { migrationsFolder: 'drizzle' })
  db.$client.exec(
    "INSERT INTO settings(key,value) VALUES ('timezone','Asia/Shanghai')",
  )
  tick = (await import('../lib/scheduler')).tick
})
beforeEach(() => {
  events.length = 0
  db.delete(meals).run()
  db.delete(mealSchedules).run()
  db.insert(mealSchedules).values(rule).run()
})
after(() => {
  hooks.deregister()
  db?.$client.close()
  rmSync(dir, { recursive: true, force: true })
})

test('开局窗口左闭右开，重复心跳只通知一次，已取消饭局不会重建', (t) => {
  let now = Date.parse('2030-01-01T10:00:00+08:00') - 1000
  t.mock.method(Date, 'now', () => now)
  assert.equal(tick().created, 0)
  now += 1000
  assert.equal(tick().created, 1)
  assert.equal(tick().created, 0)
  db.update(meals).set({ status: 'cancelled' }).run()
  assert.equal(tick().created, 0)
  db.delete(meals).run()
  now += 3600_000
  assert.deepEqual(tick(), { created: 0, started: 0, finished: 0 })
  now += 60_000
  assert.equal(tick().created, 0)
  assert.deepEqual(events, ['meal_created'])
})

test('覆盖提前 72 小时的跨日规则，截止后仅流转已有饭局', (t) => {
  let now = Date.parse('2030-01-01T12:00:00+08:00')
  t.mock.method(Date, 'now', () => now)
  db.update(mealSchedules).set({ createLeadHours: 72 }).run()
  assert.equal(tick().created, 3)
  assert.deepEqual(
    db
      .select()
      .from(meals)
      .all()
      .map((m) => m.date)
      .sort(),
    ['2030-01-02', '2030-01-03', '2030-01-04'],
  )
  now += 23 * 3600_000
  assert.equal(tick().started, 1)
  assert.equal(tick().started, 0)
  assert.deepEqual(events.slice(3), ['cooking'])
})

test('开局提前量必须严格大于截止提前量', async () => {
  const { updateSchedule } = await import('../lib/actions/admin')
  for (const deadlineLeadMinutes of [120, 121]) {
    assert.deepEqual(
      await updateSchedule(rule.id, { ...rule, deadlineLeadMinutes }),
      { ok: false, error: 'err.scheduleLeadInvalid' },
    )
  }
  assert.deepEqual(await updateSchedule(rule.id, rule), { ok: true })
})
