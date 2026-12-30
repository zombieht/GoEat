import assert from 'node:assert/strict'
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { NextRequest } from 'next/server'
import nextConfig from '../next.config'

const origin = 'https://goeat.test'
const secret = 'test-cron-secret'

let cleanup: () => Promise<void>
after(() => cleanup())

before(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'goeat-health-'))
  process.env.DATA_DIR = dir
  process.env.CRON_SECRET = secret
  process.env.APP_VERSION = 'test-version'

  // 在 Node 测试进程中沿用 Next.js 服务端对 server-only 标记的空实现。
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
  const { db } = await import('../lib/db/client')
  cleanup = async () => {
    db.$client.close()
    hooks.deregister()
    await rm(dir, { recursive: true, force: true })
  }
  migrate(db, { migrationsFolder: 'drizzle' })
})

test('全局安全响应头与静态缓存规则并存', async () => {
  const rules = await nextConfig.headers!()
  const global = rules.find((rule) => rule.source === '/:path*')
  assert.ok(global)
  const headers = new Headers(
    global.headers.map(({ key, value }): [string, string] => [key, value]),
  )
  assert.equal(headers.get('X-Content-Type-Options'), 'nosniff')
  assert.equal(headers.get('Referrer-Policy'), 'same-origin')
  assert.equal(headers.get('X-Frame-Options'), 'SAMEORIGIN')
  assert.equal(
    headers.get('Permissions-Policy'),
    'camera=(), microphone=(), geolocation=()',
  )
  assert.ok(
    rules.some(
      (rule) =>
        rule.source === '/thumbnails/:path*' &&
        rule.headers.some(({ key }) => key === 'Cache-Control'),
    ),
  )
})

test('健康检查无需登录且不放行相似路径', async () => {
  const { proxy } = await import('../proxy')
  const request = (path: string) => proxy(new NextRequest(origin + path))
  assert.equal(
    (await request('/api/health')).headers.get('x-middleware-next'),
    '1',
  )
  assert.equal((await request('/api/health-admin')).status, 401)
  assert.equal((await request('/api/health/private')).status, 401)
})

test('健康检查返回版本号，数据库异常时不暴露内部信息', async (t) => {
  const { GET } = await import('../app/api/health/route')
  const { db } = await import('../lib/db/client')
  const healthy = await GET()
  assert.equal(healthy.status, 200)
  assert.equal(healthy.headers.get('Cache-Control'), 'no-store')
  assert.deepEqual(await healthy.json(), { ok: true, version: 'test-version' })

  t.mock.method(db, 'get', () => {
    throw new Error('读取 /data/app.db 失败')
  })
  const failed = await GET()
  assert.equal(failed.status, 503)
  assert.equal(failed.headers.get('Cache-Control'), 'no-store')
  assert.deepEqual(await failed.json(), { ok: false })
})

test('上传文件拒绝越界、相邻目录与导入文件，正常图片禁止类型嗅探', async () => {
  const { GET } = await import('../app/api/uploads/[...path]/route')
  const { UPLOAD_DIR, DATA_DIR } = await import('../lib/env')
  const request = new Request(origin + '/api/uploads/')
  const load = (...path: string[]) =>
    GET(request, { params: Promise.resolve({ path }) })
  for (const dir of ['uploads/dishes', 'uploads/imports', 'uploads-backup']) {
    await mkdir(join(DATA_DIR, dir), { recursive: true })
    await writeFile(join(DATA_DIR, dir, 'photo.webp'), dir)
  }
  await symlink(join(DATA_DIR, 'app.db'), join(UPLOAD_DIR, 'outside'))
  await symlink(join(UPLOAD_DIR, 'imports'), join(UPLOAD_DIR, 'alias'))
  for (const path of [
    ['outside'],
    ['alias', 'photo.webp'],
    ['..', 'app.db'],
    ['..', 'uploads-backup', 'photo.webp'],
    [join(DATA_DIR, 'uploads-backup', 'photo.webp')],
    ['imports', 'photo.webp'],
    ['dishes', '..', 'imports', 'photo.webp'],
    [join(UPLOAD_DIR, 'imports', 'photo.webp')],
  ]) {
    assert.equal((await load(...path)).status, 404)
  }

  const image = await load('dishes', 'photo.webp')
  assert.equal(image.status, 200)
  assert.equal(image.headers.get('Content-Type'), 'image/webp')
  assert.equal(image.headers.get('X-Content-Type-Options'), 'nosniff')
  assert.equal(await image.text(), 'uploads/dishes')
})

test('调度心跳兼容 GET 和 POST，拒绝缺失、等长错误和不同长度的密钥', async () => {
  const { GET, POST } = await import('../app/api/cron/tick/route')
  const url = origin + '/api/cron/tick'
  for (const [method, handler] of Object.entries({ GET, POST })) {
    const call = (authorization: string) =>
      handler(new Request(url, { method, headers: { authorization } }))
    for (const invalid of [
      '',
      'Bearer x',
      'Bearer test-cron-secreX',
      'Basic ' + secret,
    ]) {
      assert.equal((await call(invalid)).status, 403)
    }
    const response = await call('Bearer ' + secret)
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), {
      ok: true,
      created: 0,
      started: 0,
      finished: 0,
    })
  }
  assert.equal((await GET(new Request(url + '?secret=' + secret))).status, 200)
  assert.equal((await GET(new Request(url + '?secret=wrong'))).status, 403)
})

test('两种 PWA 图标尺寸分别声明 any 和 maskable', async () => {
  const { icons }: { icons: { sizes: string; purpose: string }[] } = JSON.parse(
    await readFile('public/manifest.json', 'utf8'),
  )
  assert.equal(icons.length, 4)
  for (const size of ['192x192', '512x512']) {
    const purposes = icons
      .filter((icon) => icon.sizes === size)
      .map((icon) => icon.purpose)
    assert.deepEqual(purposes.sort(), ['any', 'maskable'])
  }
})

test('迁移失败和核心表缺失都返回不含内部详情的 503', async () => {
  const { GET } = await import('../app/api/health/route')
  const { db } = await import('../lib/db/client')
  assert.equal(db.$client.pragma('temp_store', { simple: true }), 2)
  globalThis.__goeatMigration = { status: 'failed', reason: 'private' }
  try {
    const result = await GET()
    assert.equal(result.status, 503)
    assert.deepEqual(await result.json(), { ok: false })
    globalThis.__goeatMigration = { status: 'ok' }
    db.$client.exec('BEGIN; DROP TABLE orders')
    assert.equal((await GET()).status, 503)
  } finally {
    if (db.$client.inTransaction) db.$client.exec('ROLLBACK')
    globalThis.__goeatMigration = undefined
  }
  assert.equal((await GET()).status, 200)
})

test('同源边界拒绝兄弟子域、协议和端口不匹配，支持反代外部地址', async () => {
  const { isSameOriginRequest } = await import('../lib/net/same-origin')
  const check = (headers: Record<string, string>) =>
    isSameOriginRequest(new Request(origin, { headers }))
  for (const site of [
    'same-origin',
    'none',
    'cross-site',
    'same-site',
    'unknown',
  ]) {
    assert.equal(
      check({ 'sec-fetch-site': site }),
      ['same-origin', 'none'].includes(site),
    )
  }
  assert.ok(check({ host: 'goeat.test', origin }))
  assert.ok(
    check({ host: 'internal', origin, 'x-forwarded-host': 'goeat.test' }),
  )
  for (const value of [
    'null',
    'http://goeat.test',
    origin + ':8080',
    'https://sub.goeat.test',
  ]) {
    assert.equal(check({ host: 'goeat.test', origin: value }), false)
  }
  assert.equal(check({}), false)
  const rule = (await nextConfig.headers!()).find(
    ({ source }) => source === '/sw.js',
  )
  assert.deepEqual(rule?.headers, [
    { key: 'Cache-Control', value: 'no-cache, must-revalidate' },
  ])
})

test('禁用 URL 密钥后仍可用 Bearer，连续失败触发一分钟退避', async (t) => {
  const { POST } = await import('../app/api/cron/tick/route')
  const url = origin + '/api/cron/tick?secret=' + secret
  process.env.CRON_ALLOW_QUERY_SECRET = '0'
  t.after(() => {
    delete process.env.CRON_ALLOW_QUERY_SECRET
  })
  const valid = new Request(url, {
    headers: { Authorization: 'Bearer ' + secret },
  })
  assert.equal((await POST(new Request(url))).status, 403)
  assert.equal((await POST(valid)).status, 200)
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  for (let i = 0; i < 10; i++)
    assert.equal((await POST(new Request(url))).status, 403)
  const limited = await POST(new Request(url))
  assert.equal(limited.status, 429)
  assert.equal(limited.headers.get('retry-after'), '60')
  now += 60_000
  assert.equal((await POST(valid)).status, 200)
})

test('生产连接收到退出信号后关闭，单独拷贝主库可读到最新 WAL 事务', async () => {
  const { spawnSync } = await import('node:child_process')
  const { copyFile } = await import('node:fs/promises')
  const { default: Database } = await import('better-sqlite3')
  for (const signal of ['SIGTERM', 'SIGINT']) {
    const dir = await mkdtemp(join(tmpdir(), 'goeat-signal-'))
    try {
      const script = `
        require('node:module').registerHooks({
          resolve(name, context, next) {
            return next(name === 'server-only' ? 'next/dist/compiled/server-only/empty.js' : name, context)
          },
        })
        const { db } = require('./lib/db/client.ts')
        const sqlite = globalThis.__sqlite
        if (sqlite !== db.$client) process.exit(2)
        sqlite.exec('PRAGMA wal_autocheckpoint=0; CREATE TABLE example(id INTEGER); INSERT INTO example VALUES(1)')
        process.once('${signal}', () => process.exit(sqlite.open ? 3 : 0))
        setInterval(() => {}, 1000)
        process.kill(process.pid, '${signal}')
      `
      const child = spawnSync(
        process.execPath,
        ['--import', 'tsx', '-e', script],
        {
          env: { ...process.env, NODE_ENV: 'production', DATA_DIR: dir },
          timeout: 10_000,
          killSignal: 'SIGKILL',
        },
      )
      assert.equal(child.status, 0, child.stderr.toString())
      const file = join(dir, 'copy.db')
      await copyFile(join(dir, 'app.db'), file)
      const copy = new Database(file, { readonly: true })
      try {
        assert.deepEqual(copy.prepare('SELECT * FROM example').get(), { id: 1 })
      } finally {
        copy.close()
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }
})
