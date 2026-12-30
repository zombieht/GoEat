import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { readPage } from '../lib/catalog-page'
import { openDatabase } from '../lib/db/open'
import * as schema from '../lib/db/schema'
import { LlmHttpError } from '../lib/llm/http'
import {
  claimCover,
  coverFailure,
  hasDueCover,
  nextCoverAvailableAt,
  renewCover,
  settleCover,
  syncCoverJob,
} from '../lib/services/cover-queue'

function setup(t: TestContext) {
  const sqlite = openDatabase(':memory:')
  t.after(() => sqlite.close())
  const db = drizzle(sqlite, { schema })
  migrate(db, { migrationsFolder: 'drizzle' })
  db.insert(schema.dishes).values({ id: 'a', name: '炖萝卜' }).run()
  return db
}

test('菜品与队列同事务回滚，不自动扫描历史无图菜品', (t) => {
  const db = setup(t)
  assert.equal(hasDueCover(db, 100), false)
  assert.throws(
    () =>
      db.transaction((tx) => {
        tx.insert(schema.dishes).values({ id: 'b', name: '排骨' }).run()
        syncCoverJob(tx, 'b', true, 0)
        throw new Error('rollback')
      }),
    /rollback/,
  )
  assert.equal(db.select().from(schema.dishes).all().length, 1)
  assert.equal(hasDueCover(db, 100), false)
})

test('下一次唤醒取待处理任务和运行中租约的最早时间，忽略永久失败', (t) => {
  const db = setup(t)
  assert.equal(nextCoverAvailableAt(db), null)
  db.insert(schema.dishes).values({ id: 'b', name: '排骨' }).run()
  syncCoverJob(db, 'a', true, 0)
  assert.equal(nextCoverAvailableAt(db), 0)
  const task = claimCover(db, 1)!
  syncCoverJob(db, 'b', true, 40)
  assert.equal(nextCoverAvailableAt(db), 31)
  renewCover(db, task, 20)
  assert.equal(nextCoverAvailableAt(db), 40)
  settleCover(db, task, { failure: { code: 'HTTP_401', retry: false } }, 21)
  assert.equal(nextCoverAvailableAt(db), 40)
  syncCoverJob(db, 'b', false, 22)
  assert.equal(nextCoverAvailableAt(db), null)
})

test('续租期间不重复领取，超时接管后旧进程不能写入', (t) => {
  const db = setup(t)
  syncCoverJob(db, 'a', true, 0)
  const first = claimCover(db, 1)!
  syncCoverJob(db, 'a', true, 3)
  assert.ok(renewCover(db, first, 20))
  assert.equal(claimCover(db, 49), undefined)
  const next = claimCover(db, 50)!
  assert.equal(next.attempts, 1)
  assert.notEqual(first.token, next.token)
  assert.equal(renewCover(db, first, 51), false)
  assert.equal(settleCover(db, first, { path: 'old' }, 52), false)
  assert.equal(settleCover(db, next, { path: 'new' }, 53), true)
  assert.equal(db.select().from(schema.dishes).get()?.imagePath, 'new')
  assert.equal(db.select().from(schema.dishCoverJobs).get(), undefined)
})

test('失败后按 30、120、600 秒退避，达到上限后再次保存可重新排队', (t) => {
  const db = setup(t)
  syncCoverJob(db, 'a', true, 0)
  const failure = coverFailure(new LlmHttpError('LLM_RATE_LIMITED', 429))
  let now = 0
  for (const delay of [30, 120, 600]) {
    const task = claimCover(db, now)!
    settleCover(db, task, { failure }, now)
    syncCoverJob(db, 'a', true, now + 1)
    now += delay
    assert.equal(hasDueCover(db, now - 1), false)
    assert.equal(hasDueCover(db, now), true)
  }
  const last = claimCover(db, now)!
  assert.equal(last.attempts, 4)
  settleCover(db, last, { failure }, now)
  assert.equal(claimCover(db, 99999), undefined)
  const failed = db.select().from(schema.dishCoverJobs).get()!
  assert.equal(failed.lastError, 'HTTP_429')
  assert.equal(failed.status, 'failed')
  syncCoverJob(db, 'a', true, now)
  assert.equal(claimCover(db, now)?.attempts, 1)
})

test('权限和参数错误不重复请求，连接中断和服务端故障可以重试', () => {
  for (const status of [400, 401, 403, 404, 408, 409, 422, 425]) {
    assert.equal(
      coverFailure(new LlmHttpError('LLM_REQUEST_FAILED', status)).retry,
      false,
    )
  }
  for (const status of [429, 500, 503]) {
    assert.equal(
      coverFailure(new LlmHttpError('LLM_REQUEST_FAILED', status)).retry,
      true,
    )
  }
  assert.equal(coverFailure(new Error('sensitive data')).code, 'COVER_FAILED')
})

test('菜品编辑后丢弃旧结果，上传照片优先，删除菜品级联清理', (t) => {
  const db = setup(t)
  syncCoverJob(db, 'a', true, 0)
  const original = claimCover(db, 1)!
  db.update(schema.dishes).set({ name: '牛肉炖萝卜' }).run()
  assert.equal(settleCover(db, original, { path: 'old' }, 2), false)
  const latest = claimCover(db, 2)!
  assert.equal(latest.dish.name, '牛肉炖萝卜')
  db.update(schema.dishes).set({ imagePath: 'manual.webp' }).run()
  assert.equal(settleCover(db, latest, { path: 'generated' }, 3), false)
  assert.equal(db.select().from(schema.dishes).get()?.imagePath, 'manual.webp')
  assert.equal(db.select().from(schema.dishCoverJobs).get(), undefined)
  db.update(schema.dishes).set({ imagePath: null }).run()
  syncCoverJob(db, 'a', true, 4)
  db.delete(schema.dishes).run()
  assert.equal(db.select().from(schema.dishCoverJobs).get(), undefined)
})

test('菜品预览随生图进度更新，续租不触发刷新，完成后移除状态', (t) => {
  const db = setup(t)
  const preview = () => readPage(db.$client, {}).items[0]
  const revision = () =>
    db.$client.prepare("SELECT revision FROM sync_clock WHERE scope='covers'").pluck().get()
  assert.equal(preview().coverStatus, null)
  syncCoverJob(db, 'a', true, 0)
  assert.equal(preview().coverStatus, 'paused')
  db.insert(schema.settings).values({ key: 'llm.image.enabled', value: '1' }).run()
  assert.equal(preview().coverStatus, 'queued')
  const first = claimCover(db, 1)!
  assert.equal(preview().coverStatus, 'running')
  assert.equal(preview().coverStartedAt, 1)
  const running = revision()
  renewCover(db, first, 10)
  assert.equal(revision(), running)
  assert.equal(preview().coverStartedAt, 1)
  settleCover(db, first, { failure: { code: 'HTTP_503', retry: true } }, 12)
  assert.notEqual(revision(), running)
  assert.equal(preview().coverStatus, 'retrying')
  assert.equal(preview().coverStartedAt, null)
  const second = claimCover(db, 42)!
  assert.equal(preview().coverStatus, 'regenerating')
  assert.equal(preview().coverStartedAt, 42)
  settleCover(db, second, { failure: { code: 'HTTP_401', retry: false } }, 43)
  assert.equal(preview().coverStatus, 'failed')
  syncCoverJob(db, 'a', true, 44)
  settleCover(db, claimCover(db, 45)!, { path: 'new.webp' }, 46)
  assert.equal(preview().coverStatus, null)
  assert.equal(preview().imagePath, 'new.webp')
})

test('拒画、响应或图片损坏及本地文件缺失均停止，瞬时网络错误才重试', () => {
  for (const error of [
    new Error('COVER_MISSING'),
    new Error('COVER_EMPTY'),
    new Error('COVER_INVALID'),
    new Error('Input buffer contains unsupported image format'),
    Object.assign(new Error(), { code: 'ENOENT' }),
    new LlmHttpError('LLM_RESPONSE_INVALID'),
    new LlmHttpError('LLM_RESPONSE_TOO_LARGE', 200),
  ])
    assert.equal(coverFailure(error).retry, false)
  for (const error of [
    new LlmHttpError('LLM_TIMEOUT'),
    new LlmHttpError('LLM_CONNECTION_FAILED'),
    Object.assign(new Error(), { code: 'ECONNRESET' }),
  ])
    assert.equal(coverFailure(error).retry, true)
})

test('下架菜品在领取和结算时取消任务', (t) => {
  const db = setup(t)
  db.update(schema.dishes).set({ status: 'archived' }).run()
  syncCoverJob(db, 'a', true, 0)
  assert.equal(claimCover(db, 0), undefined)
  assert.equal(nextCoverAvailableAt(db), null)
  db.insert(schema.dishes).values({ id: 'b', name: '炒饭' }).run()
  syncCoverJob(db, 'b', true, 1)
  const task = claimCover(db, 1)!
  db.update(schema.dishes).set({ status: 'archived' }).run()
  assert.equal(settleCover(db, task, { path: 'stale' }, 2), false)
  assert.equal(nextCoverAvailableAt(db), null)
})

test('仅修改提示词截断范围之外的步骤可保留封面', (t) => {
  const db = setup(t)
  const prefix = '煮'.repeat(1600)
  db.update(schema.dishes)
    .set({ instructions: prefix + '甲' })
    .run()
  syncCoverJob(db, 'a', true, 0)
  const task = claimCover(db, 0)!
  db.update(schema.dishes)
    .set({ instructions: prefix + '乙' })
    .run()
  assert.equal(settleCover(db, task, { path: 'new' }, 1), true)
})
