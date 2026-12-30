import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { createRequire, registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, mock, test } from 'node:test'
import Database from 'better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { withArchive } from '../lib/menu-archive'

const load = createRequire(import.meta.url)

let cleanup: (() => Promise<void>) | undefined
let backupRoute: typeof import('../app/api/admin/backup/route')
let buildBackupArchive: typeof import('../lib/backup').buildBackupArchive
let dataDir = ''
let currentSession = ''

function backupRequest() {
  return new Request('http://localhost/api/admin/backup', {
    headers: { 'sec-fetch-site': 'same-origin' },
  })
}

async function readStream(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const reader = stream.getReader()
  const chunks: Buffer[] = []
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (value) chunks.push(Buffer.from(value))
  }
  return Buffer.concat(chunks)
}

before(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'goeat-backup-test-'))
  process.env.DATA_DIR = dataDir
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      return nextResolve(
        specifier === 'server-only'
          ? 'next/dist/compiled/server-only/empty.js'
          : specifier,
        context,
      )
    },
  })
  const cookiesMock = mock.method(
    load('next/headers'),
    'cookies',
    async () => ({
      get: (name: string) =>
        name === 'goeat_session' && currentSession
          ? { value: currentSession }
          : undefined,
      set: () => {},
      delete: () => {},
    }),
  )

  const { db } = await import('../lib/db/client')
  migrate(db, { migrationsFolder: 'drizzle' })
  const { users, settings } = await import('../lib/db/schema')
  const { signSession } = await import('../lib/auth/session')

  const admin = db
    .insert(users)
    .values({ name: '管理员', passwordHash: 'hash', isAdmin: true })
    .returning()
    .get()
  const member = db
    .insert(users)
    .values({ name: '成员', passwordHash: 'hash', isAdmin: false })
    .returning()
    .get()
  db.insert(settings)
    .values({ key: 'familyName', value: '备份测试家' })
    .onConflictDoNothing()
    .run()

  // 写入测试文件：正常上传图、应排除的 imports/ 与 secret 文件
  await mkdir(join(dataDir, 'uploads', 'dishes'), { recursive: true })
  await mkdir(join(dataDir, 'uploads', 'imports'), { recursive: true })
  await writeFile(join(dataDir, 'uploads', 'dishes', 'dish.webp'), 'IMG_DATA')
  await writeFile(join(dataDir, 'uploads', 'imports', 'tmp.webp'), 'TMP_DATA')
  await writeFile(join(dataDir, 'uploads', 'leaked.secret'), 'TOP_SECRET')
  await writeFile(join(dataDir, 'auth.secret'), 'AUTH_SECRET_VALUE')

  const adminToken = await signSession({
    userId: admin.id,
    name: admin.name,
    isAdmin: true,
    sv: 0,
  })
  const memberToken = await signSession({
    userId: member.id,
    name: member.name,
    isAdmin: false,
    sv: 0,
  })
  ;(globalThis as Record<string, unknown>).__backupTestTokens = {
    adminToken,
    memberToken,
  }

  buildBackupArchive = (await import('../lib/backup')).buildBackupArchive
  backupRoute = await import('../app/api/admin/backup/route')

  cleanup = async () => {
    cookiesMock.mock.restore()
    db.$client.close()
    hooks.deregister()
    await rm(dataDir, { recursive: true, force: true })
  }
})

after(() => cleanup?.())

test('在线备份生成一致性 SQLite 快照与上传文件，排除 imports 与 secret', async () => {
  const { adminToken } = (globalThis as Record<string, unknown>)
    .__backupTestTokens as { adminToken: string }
  currentSession = adminToken

  const res = await backupRoute.GET(backupRequest())
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'application/zip')
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff')

  const zipBuf = await readStream(res.body!)
  const tmpExtract = await mkdtemp(join(tmpdir(), 'goeat-backup-verify-'))
  try {
    await withArchive(
      new Blob([new Uint8Array(zipBuf)]),
      () => true,
      async (files) => {
        const names = [...files.keys()]
        assert.ok(names.includes('backup-manifest.json'))
        assert.ok(names.includes('app.db'))
        assert.ok(names.includes('uploads/dishes/dish.webp'))
        assert.ok(!names.some((n) => n.includes('imports/')))
        assert.ok(!names.some((n) => n.endsWith('.secret')))

        const manifest = JSON.parse(
          (await files.get('backup-manifest.json')!()).toString('utf8'),
        )
        assert.equal(manifest.app, 'goeat')
        assert.equal(manifest.includesSecrets, false)

        // 验证快照数据库能被 SQLite 正常打开并包含 WAL 最新写入的数据
        const dbFile = join(tmpExtract, 'restored.db')
        await writeFile(dbFile, await files.get('app.db')!())
        const restored = new Database(dbFile, { readonly: true })
        try {
          const row = restored
            .prepare('SELECT value FROM settings WHERE key = ?')
            .get('familyName') as { value: string } | undefined
          assert.equal(row?.value, '备份测试家')
        } finally {
          restored.close()
        }
      },
    )
  } finally {
    await rm(tmpExtract, { recursive: true, force: true })
  }
})

test('备份接口拒绝未登录、非管理员、跨站与并发请求，取消流后释放锁', async () => {
  const { adminToken, memberToken } = (globalThis as Record<string, unknown>)
    .__backupTestTokens as { adminToken: string; memberToken: string }

  currentSession = ''
  const unauth = await backupRoute.GET(backupRequest())
  assert.equal(unauth.status, 401)

  currentSession = memberToken
  const nonAdmin = await backupRoute.GET(backupRequest())
  assert.equal(nonAdmin.status, 403)

  currentSession = adminToken
  const crossSite = await backupRoute.GET(
    new Request('http://localhost/api/admin/backup', {
      headers: { 'sec-fetch-site': 'cross-site' },
    }),
  )
  assert.equal(crossSite.status, 403)

  // 启动一次备份但不读完，验证并发返回 429，取消流后锁释放
  const first = await backupRoute.GET(backupRequest())
  assert.equal(first.status, 200)
  const concurrent = await backupRoute.GET(backupRequest())
  assert.equal(concurrent.status, 429)

  const reader = first.body!.getReader()
  await reader.read()
  await reader.cancel()

  // 取消后锁已释放，再次请求应成功，且临时目录已清理
  let released = false
  const stream = buildBackupArchive({
    onFinished: () => {
      released = true
    },
  })
  const r2 = stream.getReader()
  await r2.cancel()
  assert.equal(released, true)

  const next = await backupRoute.GET(backupRequest())
  assert.equal(next.status, 200)
  await readStream(next.body!)

  const leftover = (await readdir(tmpdir())).filter((n) =>
    n.startsWith('goeat-backup-'),
  )
  // 排除当前测试自身目录 goeat-backup-test-*
  assert.equal(
    leftover.filter((n) => !n.startsWith('goeat-backup-test-')).length,
    0,
  )
})

test('导出和备份租约相互独立，过期流取消不会解锁新请求', async (t) => {
  const { leasedExport } = await import('../lib/backup')
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const build = () => new ReadableStream<Uint8Array>()
  const first = leasedExport('menu', build)!
  const backup = leasedExport('backup', build)!
  assert.equal(leasedExport('menu', build), null)
  now += 300_000
  const second = leasedExport('menu', build)!
  await first.cancel()
  assert.equal(leasedExport('menu', build), null)
  await second.cancel()
  await backup.cancel()
  assert.throws(() =>
    leasedExport('menu', () => {
      throw Error('failed')
    }),
  )
  await leasedExport('menu', build)!.cancel()
})

test('大快照逐块输出，单块不会随数据库大小增长', async () => {
  const sqlite = new Database(':memory:')
  try {
    sqlite.exec(
      'CREATE TABLE large(data BLOB); INSERT INTO large VALUES(zeroblob(2097152))',
    )
    const reader = buildBackupArchive({ sqlite }).getReader()
    let total = 0
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      assert.ok(chunk.value.byteLength <= 64 * 1024)
      total += chunk.value.byteLength
    }
    assert.ok(total > 2 * 1024 * 1024)
  } finally {
    sqlite.close()
  }
})
