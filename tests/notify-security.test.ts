import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import * as http from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import {
  decryptChannelUrl,
  encryptChannelUrl,
  maskChannelUrl,
  migrateNotifyChannelUrls,
  toPublicNotifyChannel,
  validateChannelEndpoint,
} from '../lib/notify/credentials'
import type { NotifyContext } from '../lib/notify/format'

let sendToChannel: typeof import('../lib/notify/dispatch').sendToChannel
let cleanupDispatch: (() => Promise<void>) | undefined

before(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'goeat-notify-dispatch-'))
  process.env.DATA_DIR = dir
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
  const mod = await import('../lib/notify/dispatch')
  sendToChannel = mod.sendToChannel
  const { db } = await import('../lib/db/client')
  cleanupDispatch = async () => {
    db.$client.close()
    hooks.deregister()
    await rm(dir, { recursive: true, force: true })
  }
})

after(() => cleanupDispatch?.())

const ctx: NotifyContext = {
  locale: 'zh',
  familyName: '测试家',
  meal: {
    id: 'm1',
    title: '晚饭',
    mealType: 'dinner',
    date: '2026-12-29',
    diningTime: '18:30',
    deadline: '17:00',
  },
  dishes: [{ name: '番茄炒蛋', total: 1, people: ['小明'] }],
  cookName: '妈妈',
  link: null,
}

async function withKey<T>(fn: (dir: string) => Promise<T> | T): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'goeat-notify-sec-'))
  const prevDir = process.env.DATA_DIR
  const prevKey = process.env.LLM_ENCRYPTION_KEY
  process.env.DATA_DIR = dir
  process.env.LLM_ENCRYPTION_KEY = randomBytes(32).toString('hex')
  try {
    return await fn(dir)
  } finally {
    if (prevDir === undefined) delete process.env.DATA_DIR
    else process.env.DATA_DIR = prevDir
    if (prevKey === undefined) delete process.env.LLM_ENCRYPTION_KEY
    else process.env.LLM_ENCRYPTION_KEY = prevKey
    await rm(dir, { recursive: true, force: true })
  }
}

test('推送渠道 URL 加密绑定渠道 ID，前端脱敏不泄露令牌', async () => {
  await withKey(() => {
    const raw = 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=secret-123'
    const cipher = encryptChannelUrl('ch-1', raw)
    assert.ok(cipher.startsWith('v1:'))
    assert.ok(!cipher.includes('secret-123'))
    assert.equal(decryptChannelUrl('ch-1', cipher), raw)
    assert.throws(() => decryptChannelUrl('ch-2', cipher))

    assert.equal(maskChannelUrl(raw), 'https://qyapi.weixin.qq.com/…')
    const pub = toPublicNotifyChannel({
      id: 'ch-1',
      name: '家庭群',
      type: 'wecom',
      url: '',
      encryptedUrl: cipher,
      allowPrivateNetwork: false,
      enabled: true,
      events: ['cooking'],
      lastSentAt: 1700000000,
      lastError: null,
      createdAt: 1700000000,
    })
    assert.equal(pub.urlMask, 'https://qyapi.weixin.qq.com/…')
    assert.equal(pub.urlConfigured, true)
    assert.equal(pub.urlUnavailable, false)
    assert.ok(!JSON.stringify(pub).includes('secret-123'))
  })
})

test('默认拒绝 HTTP 与私网推送地址，开启内网开关后允许', () => {
  assert.deepEqual(
    validateChannelEndpoint('http://192.168.1.5:8080/hook', false),
    { ok: false, code: 'unsafe' },
  )
  assert.deepEqual(
    validateChannelEndpoint('https://127.0.0.1/hook', false),
    { ok: false, code: 'unsafe' },
  )
  assert.deepEqual(
    validateChannelEndpoint('http://example.com/hook', false),
    { ok: false, code: 'unsafe' },
  )
  assert.equal(
    validateChannelEndpoint('https://api.day.app/token', false).ok,
    true,
  )
  assert.equal(
    validateChannelEndpoint('http://192.168.1.5:8080/hook', true).ok,
    true,
  )
})

test('旧版明文通知渠道自动迁移加密，内网旧渠道自动开启 allow_private_network', async () => {
  await withKey((dir) => {
    const sqlite = new Database(join(dir, 'app.db'))
    try {
      migrate(drizzle(sqlite), { migrationsFolder: join(process.cwd(), 'drizzle') })
      sqlite
        .prepare(
          "INSERT INTO notify_channels (id, name, type, url, events) VALUES (?, ?, ?, ?, '[\"cooking\"]')",
        )
        .run('pub', '飞书群', 'feishu', 'https://open.feishu.cn/open-apis/bot/v2/hook/abc')
      sqlite
        .prepare(
          "INSERT INTO notify_channels (id, name, type, url, events) VALUES (?, ?, ?, ?, '[\"cooking\"]')",
        )
        .run('lan', '内网钩子', 'webhook', 'http://192.168.1.20:8123/api/webhook/goeat')

      migrateNotifyChannelUrls(sqlite)

      const rows = sqlite
        .prepare(
          'SELECT id, url, encrypted_url AS encryptedUrl, allow_private_network AS allowPrivate FROM notify_channels ORDER BY id',
        )
        .all() as Array<{
        id: string
        url: string
        encryptedUrl: string
        allowPrivate: number
      }>
      assert.equal(rows.length, 2)
      const lan = rows.find((r) => r.id === 'lan')!
      const pub = rows.find((r) => r.id === 'pub')!
      assert.equal(lan.url, '')
      assert.equal(lan.allowPrivate, 1)
      assert.equal(
        decryptChannelUrl('lan', lan.encryptedUrl),
        'http://192.168.1.20:8123/api/webhook/goeat',
      )
      assert.equal(pub.url, '')
      assert.equal(pub.allowPrivate, 0)
      assert.equal(
        decryptChannelUrl('pub', pub.encryptedUrl),
        'https://open.feishu.cn/open-apis/bot/v2/hook/abc',
      )
    } finally {
      sqlite.close()
    }
  })
})

test('sendToChannel 默认拦截回环地址，开启内网开关后可正常 POST 且拦截 3xx 重定向', async () => {
  let received = ''
  const server = http.createServer((req, res) => {
    if (req.url === '/redirect') {
      res.writeHead(302, { Location: 'http://127.0.0.1/other' })
      res.end()
      return
    }
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      received = Buffer.concat(chunks).toString('utf8')
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end('{"ok":true}')
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as { port: number }
  try {
    const blocked = await sendToChannel(
      {
        type: 'webhook',
        url: `http://127.0.0.1:${port}/hook`,
        allowPrivateNetwork: false,
      },
      'test',
      ctx,
    )
    assert.match(blocked ?? '', /blocked/i)

    const okErr = await sendToChannel(
      {
        type: 'webhook',
        url: `http://127.0.0.1:${port}/hook`,
        allowPrivateNetwork: true,
      },
      'test',
      ctx,
    )
    assert.equal(okErr, null)
    assert.equal(JSON.parse(received).event, 'test')

    const redirErr = await sendToChannel(
      {
        type: 'webhook',
        url: `http://127.0.0.1:${port}/redirect`,
        allowPrivateNetwork: true,
      },
      'test',
      ctx,
    )
    assert.match(redirErr ?? '', /redirect/i)
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
