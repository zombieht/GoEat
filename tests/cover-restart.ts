import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import sharp from 'sharp'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { openDatabase } from '../lib/db/open'

async function until(check: () => unknown, timeout: number) {
  const end = Date.now() + timeout
  while (!check()) {
    if (Date.now() > end) assert.fail('等待队列状态切换超时')
    await delay(200)
  }
}

// 需要生产构建。使用真实时钟，确认服务启动无需访问页面或重新保存菜品。
test(
  '生图时强制停止进程，重启后自动接管并在 503 后退避重试',
  { timeout: 100_000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'goeat-cover-restart-'))
    const db = openDatabase(join(dir, 'app.db'))
    let server: ChildProcess | undefined
    const start = () => {
      server = spawn(
        process.execPath,
        [
          'node_modules/next/dist/bin/next',
          'start',
          '-H',
          '127.0.0.1',
          '-p',
          '0',
        ],
        {
          env: { ...process.env, DATA_DIR: dir, AUTH_SECRET: randomUUID() },
          stdio: ['ignore', 'ignore', 'inherit'],
        },
      )
    }
    async function stop() {
      if (server && server.exitCode === null && !server.signalCode) {
        const exited = once(server, 'exit')
        server.kill('SIGKILL')
        await exited
      }
    }
    const image = await sharp({
      create: { width: 64, height: 48, channels: 3, background: '#93643a' },
    })
      .png()
      .toBuffer()
    const calls: number[] = []
    const model = createServer((req, res) => {
      req.resume()
      calls.push(Date.now())
      if (calls.length === 1) return
      if (calls.length === 2) {
        res.writeHead(503).end()
        return
      }
      res.setHeader('Content-Type', 'application/json')
      res.end(
        JSON.stringify({ data: [{ b64_json: image.toString('base64') }] }),
      )
    })
    t.after(async () => {
      await stop()
      model.closeAllConnections()
      model.close()
      db.close()
      await rm(dir, { recursive: true, force: true })
    })
    model.listen(0, '127.0.0.1')
    await once(model, 'listening')
    const addr = model.address()
    assert.ok(addr && typeof addr !== 'string')
    migrate(drizzle(db), { migrationsFolder: 'drizzle' })
    for (const [key, value] of Object.entries({
      enabled: '1',
      baseUrl: 'http://127.0.0.1:' + addr.port,
      allowPrivateNetwork: '1',
      model: 'test',
    }))
      db.prepare('INSERT INTO settings(key,value) VALUES (?,?)').run(
        'llm.image.' + key,
        value,
      )
    db.exec(
      "INSERT INTO dishes(id,name) VALUES ('test','重启测试菜'); INSERT INTO dish_cover_jobs(dish_id) VALUES ('test')",
    )
    const job = db.prepare(
      "SELECT status,attempts,last_error FROM dish_cover_jobs WHERE dish_id='test'",
    )
    start()
    await until(() => calls.length === 1, 15000)
    await stop()
    assert.deepEqual(job.get(), {
      status: 'running',
      attempts: 1,
      last_error: null,
    })
    start()
    await until(
      () =>
        calls.length === 2 &&
        db
          .prepare("SELECT 1 FROM dish_cover_jobs WHERE status='pending'")
          .get(),
      40000,
    )
    assert.deepEqual(job.get(), {
      status: 'pending',
      attempts: 1,
      last_error: 'HTTP_503',
    })
    await until(() => !job.get(), 40000)
    assert.equal(calls.length, 3)
    assert.ok(calls[2] - calls[1] >= 29000)
    const dish = db
      .prepare("SELECT image_path FROM dishes WHERE id='test'")
      .get() as { image_path: string }
    assert.equal(
      (await sharp(join(dir, 'uploads', dish.image_path)).metadata()).format,
      'webp',
    )
  },
)
