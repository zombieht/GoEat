import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before, beforeEach } from 'node:test'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { pantryItems } from '../lib/db/schema'
import type { PantryLocation } from '../lib/pantry'

const dir = mkdtempSync(join(tmpdir(), 'goeat-pantry-clear-'))
process.env.DATA_DIR = dir
const stubs = new Set([
  'next/cache',
  '@/lib/auth/user',
  '@/lib/i18n/server',
  '@/lib/settings',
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
let service: typeof import('../lib/services/pantry')
let actions: typeof import('../lib/actions/pantry')
let loggedIn = true
const refreshed: string[] = []
export const getCurrentUser = async () => (loggedIn ? { id: 'u' } : null)
export const getT = async () => (key: string) => key
export const getSettings = () => ({ timezone: 'Asia/Shanghai' })
export const revalidatePath = (path: string) => refreshed.push(path)

const today = '2026-12-30'
before(async () => {
  db = (await import('../lib/db/client')).db
  migrate(db, { migrationsFolder: 'drizzle' })
  service = await import('../lib/services/pantry')
  actions = await import('../lib/actions/pantry')
})
beforeEach(() => {
  loggedIn = true
  refreshed.length = 0
  db.delete(pantryItems).run()
  db.insert(pantryItems)
    .values([
      { name: '过期', quantity: 1, expiresOn: '2026-12-29' },
      { name: '用完', quantity: 0, location: 'freezer' },
      { name: '过期且用完', quantity: 0, expiresOn: '2026-12-28' },
      { name: '今天到期', quantity: 1, expiresOn: today },
      { name: '明天到期', quantity: 2, expiresOn: '2026-12-31' },
      { name: '未标数量', quantity: null, location: 'pantry' },
      { name: '正常', quantity: 3, location: 'pantry' },
    ])
    .run()
})
after(() => {
  hooks.deregister()
  db?.$client.close()
  rmSync(dir, { recursive: true, force: true })
})

test('只清理过期和用完项，保留今天到期、未过期和未标数量的库存', () => {
  assert.equal(service.clearPantryItems({ mode: 'stale' }, today), 3)
  assert.deepEqual(
    new Set(service.listPantry().map((item) => item.name)),
    new Set(['今天到期', '明天到期', '未标数量', '正常']),
  )
})

test('分区清空忽略无效与重复分区，保留未选分区', () => {
  const clear = (locations: PantryLocation[]) =>
    service.clearPantryItems({ mode: 'locations', locations }, today)
  assert.equal(clear([]), 0)
  assert.equal(clear(['非法' as PantryLocation]), 0)
  assert.equal(clear(['fridge', 'freezer', 'fridge']), 5)
  assert.deepEqual(
    service.listPantry().map((item) => item.location),
    ['pantry', 'pantry'],
  )
})

test('全部清空返回实际删除数，重复清空返回零', () => {
  assert.equal(service.clearPantryItems({ mode: 'all' }, today), 7)
  assert.deepEqual(service.listPantry(), [])
  assert.equal(service.clearPantryItems({ mode: 'all' }, today), 0)
})

test('拒绝未登录和非法范围，库存保持不变', async () => {
  loggedIn = false
  assert.deepEqual(await actions.clearPantry({ mode: 'all' }), {
    ok: false,
    error: 'err.loginRequired',
  })
  loggedIn = true
  for (const input of [
    null,
    {},
    { mode: 'unknown' },
    { mode: 'all', locations: ['fridge'] },
    { mode: 'locations', locations: [] },
    { mode: 'locations', locations: ['fridge', '其他'] },
  ]) {
    assert.deepEqual(await actions.clearPantry(input), {
      ok: false,
      error: 'pantry.clearInvalid',
    })
  }
  assert.equal(service.listPantry().length, 7)
  assert.deepEqual(refreshed, [])
})

test('清理成功后返回实际删除数并刷新冰箱和首页', async () => {
  assert.deepEqual(
    await actions.clearPantry({ mode: 'locations', locations: ['pantry'] }),
    {
      ok: true,
      deleted: 2,
    },
  )
  assert.deepEqual(refreshed, ['/pantry', '/home'])
})
