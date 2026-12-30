import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire, registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, mock, test } from 'node:test'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { notifyChannels, users } from '../lib/db/schema'

const dir = mkdtempSync(join(tmpdir(), 'goeat-notify-actions-'))
process.env.DATA_DIR = dir
const load = createRequire(import.meta.url)
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(
      specifier === 'server-only'
        ? 'next/dist/compiled/server-only/empty.js'
        : specifier,
      context,
    )
  },
})
let token = ''
mock.method(load('next/headers'), 'cookies', async () => ({
  get: (key: string) =>
    key === 'goeat_session' ? { value: token } : undefined,
}))
mock.method(load('next/cache'), 'revalidatePath', () => {})
const { db } = load('../lib/db/client') as typeof import('../lib/db/client')
const { signSession } = load(
  '../lib/auth/session',
) as typeof import('../lib/auth/session')
const { saveNotifyChannel, testNotifyChannel } = load(
  '../lib/actions/notify',
) as typeof import('../lib/actions/notify')
migrate(db, { migrationsFolder: 'drizzle' })
after(() => {
  mock.restoreAll()
  hooks.deregister()
  db.$client.close()
  rmSync(dir, { recursive: true, force: true })
})

test('通知渠道要求管理员，留空保留密文，关闭内网权限时复核原地址并记录发送结果', async (t) => {
  let status = 503
  const server = createServer((req, res) => {
    req.resume()
    res.writeHead(status).end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
  })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const input = {
    name: '家庭通知',
    type: 'webhook' as const,
    url: `http://127.0.0.1:${address.port}/token`,
    allowPrivateNetwork: true,
    enabled: true,
    events: [],
  }
  for (const isAdmin of [false, true]) {
    const user = db
      .insert(users)
      .values({
        name: isAdmin ? '管理员' : '成员',
        passwordHash: 'hash',
        isAdmin,
      })
      .returning()
      .get()
    token = await signSession({
      userId: user.id,
      name: user.name,
      isAdmin,
      sv: 0,
    })
    assert.equal((await saveNotifyChannel(null, input)).ok, isAdmin)
  }
  const read = () => db.select().from(notifyChannels).get()!
  const saved = read()
  assert.equal(saved.url, '')
  assert.ok(saved.encryptedUrl?.startsWith('v1:'))
  const edit = { ...input, id: saved.id, url: '', name: '改名' }
  assert.ok((await saveNotifyChannel(saved.id, edit)).ok)
  assert.equal(read().encryptedUrl, saved.encryptedUrl)
  const blocked = { ...edit, allowPrivateNetwork: false }
  assert.equal((await saveNotifyChannel(saved.id, blocked)).ok, false)
  assert.equal((await testNotifyChannel(blocked)).ok, false)
  assert.equal(read().allowPrivateNetwork, true)
  assert.equal(read().lastSentAt, null)
  assert.equal((await testNotifyChannel(edit)).ok, false)
  assert.match(read().lastError!, /HTTP 503/)
  assert.ok(read().lastSentAt)
  status = 200
  assert.ok((await testNotifyChannel(edit)).ok)
  assert.equal(read().lastError, null)
  assert.ok(read().lastSentAt)
})
