import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { dishes, meals, orders, users } from '../lib/db/schema'

const dir = mkdtempSync(join(tmpdir(), 'goeat-recommend-'))
process.env.DATA_DIR = dir
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'server-only')
      return next('next/dist/compiled/server-only/empty.js', context)
    if (['@/lib/llm/settings', '@/lib/llm/client'].includes(specifier))
      return { shortCircuit: true, url: import.meta.url }
    return next(specifier, context)
  },
})

const prompts: string[] = []
export const getStoredLlmConfig = () => ({
  enabled: true,
  recommendEnabled: true,
})
export async function chatJson(_: unknown, request: { user: string }) {
  prompts.push(request.user)
  throw new Error('测试模型不可用')
}

const input = {
  meal: { id: 'current', date: '2026-12-30', mealType: 'dinner' },
  plan: { __any__: 1 },
  locale: 'zh',
} as const
const now = 1_800_000_000
let db: typeof import('../lib/db/client').db
let recommend: typeof import('../lib/recommend/service').smartRecommend

before(async () => {
  db = (await import('../lib/db/client')).db
  migrate(db, { migrationsFolder: 'drizzle' })
  recommend = (await import('../lib/recommend/service')).smartRecommend
  db.insert(users).values({ id: 'u', name: '成员', passwordHash: 'hash' }).run()
  for (const id of ['recent', 'old', 'chosen']) {
    db.insert(dishes).values({ id, name: id, createdBy: 'u' }).run()
  }
  for (const id of ['recent', 'old']) {
    const diningTime = now - 4 * 86400 - (id === 'old' ? 1 : 0)
    db.insert(meals)
      .values({
        id,
        diningTime,
        orderDeadline: diningTime,
        mealType: 'dinner',
        date: '2026-12-26',
        status: 'done',
        createdBy: 'u',
      })
      .run()
    db.insert(orders)
      .values({ mealId: id, userId: 'u', dishId: id, quantity: 1 })
      .run()
  }
})

after(() => {
  hooks.deregister()
  db.$client.close()
  rmSync(dir, { recursive: true, force: true })
})

test('模型失败退回规则，排除已点菜，四天边界内的菜品降权', async (t) => {
  t.mock.method(Date, 'now', () => now * 1000)
  t.mock.method(console, 'warn', () => {})
  const result = await recommend({ ...input, excludeIds: ['chosen'] })
  assert.equal(result.source, 'rules')
  assert.equal(result.llmFailed, true)
  assert.deepEqual(
    result.picks.map((p) => p.id),
    ['old'],
  )
  assert.equal(prompts.length, 1)
  assert.doesNotMatch(prompts[0], /chosen/)
  assert.match(prompts[0], /^最近几天吃过：recent$/m)
  const all = await recommend({
    ...input,
    plan: { __any__: 3 },
    excludeIds: ['chosen'],
  })
  assert.deepEqual(
    all.picks.map((p) => p.id),
    ['old', 'recent'],
  )
})

test('候选全部排除时跳过模型，不报告模型故障', async () => {
  const calls = prompts.length
  const result = await recommend({
    ...input,
    excludeIds: ['chosen', 'recent', 'old'],
  })
  assert.deepEqual(result.picks, [])
  assert.equal(result.llmFailed, false)
  assert.equal(prompts.length, calls)
})
