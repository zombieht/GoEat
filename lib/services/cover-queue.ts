import { randomUUID } from 'node:crypto'
import { and, asc, eq, inArray, isNull, lte, min } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import type * as schema from '../db/schema'
import { dishes, dishCoverJobs as jobs, type Dish } from '../db/schema'
import { bumpCoverRevision } from '../db/cover-revision'
import { COVER_RECIPE_LIMIT } from '../llm/cover'
import { LlmHttpError } from '../llm/http'

type Connection = BetterSQLite3Database<typeof schema>
export const LEASE_SECONDS = 30
const RETRY_SECONDS = [30, 120, 600]

export type CoverTask = {
  dish: Dish
  token: string
  attempts: number
}

// 与菜品写入共用事务。重复保存不打断正在处理的任务或跳过退避时间。
export function syncCoverJob(
  tx: Connection,
  dishId: string,
  needed: boolean,
  now: number,
) {
  if (!needed) {
    tx.delete(jobs).where(eq(jobs.dishId, dishId)).run()
    return false
  }
  tx.insert(jobs)
    .values({ dishId, availableAt: now })
    .onConflictDoUpdate({
      target: jobs.dishId,
      set: {
        status: 'pending',
        attempts: 0,
        startedAt: null,
        availableAt: now,
        leaseToken: null,
        lastError: null,
      },
      setWhere: eq(jobs.status, 'failed'),
    })
    .run()
  return true
}

const scheduled = inArray(jobs.status, ['pending', 'running'])

// 等待重试和运行中租约到期共用同一个唤醒时间，永久失败的任务不再调度。
export function nextCoverAvailableAt(db: Connection): number | null {
  return (
    db
      .select({ nextAt: min(jobs.availableAt) })
      .from(jobs)
      .where(scheduled)
      .get()?.nextAt ?? null
  )
}

function due(now: number) {
  return and(scheduled, lte(jobs.availableAt, now))
}

export function hasDueCover(db: Connection, now: number) {
  return !!db
    .select({ id: jobs.dishId })
    .from(jobs)
    .where(due(now))
    .limit(1)
    .get()
}

// 只在领取和完成时持有写锁，网络请求和文件操作均在事务外。
export function claimCover(db: Connection, now: number): CoverTask | undefined {
  return db.transaction(
    (tx) => {
      const job = tx
        .select()
        .from(jobs)
        .where(due(now))
        .orderBy(asc(jobs.availableAt), asc(jobs.dishId))
        .limit(1)
        .get()
      if (!job) return
      const dish = tx
        .select()
        .from(dishes)
        .where(eq(dishes.id, job.dishId))
        .get()
      if (!dish || dish.imagePath || dish.status === 'archived') {
        tx.delete(jobs).where(eq(jobs.dishId, job.dishId)).run()
        return
      }
      const token = randomUUID()
      // 中断恢复沿用本轮尝试，只有确认失败才消耗重试额度。
      const attempts = job.attempts + (job.status === 'running' ? 0 : 1)
      tx.update(jobs)
        .set({
          status: 'running',
          startedAt: now,
          leaseToken: token,
          availableAt: now + LEASE_SECONDS,
          attempts,
        })
        .where(eq(jobs.dishId, dish.id))
        .run()
      tx.run(bumpCoverRevision)
      return { dish, token, attempts }
    },
    { behavior: 'immediate' },
  )
}

function owned(task: CoverTask) {
  return and(
    eq(jobs.dishId, task.dish.id),
    eq(jobs.status, 'running'),
    eq(jobs.leaseToken, task.token),
  )
}

export function renewCover(db: Connection, task: CoverTask, now: number) {
  return (
    db
      .update(jobs)
      .set({ availableAt: now + LEASE_SECONDS })
      .where(owned(task))
      .run().changes === 1
  )
}

const networkErrors = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EPIPE',
  'EAI_AGAIN',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'ENETDOWN',
])

export function coverFailure(error: unknown) {
  if (error instanceof LlmHttpError) {
    const { status } = error
    const retry = status
      ? status === 429 || (status >= 500 && status < 600)
      : ['LLM_TIMEOUT', 'LLM_CONNECTION_FAILED'].includes(error.message)
    return { code: status ? 'HTTP_' + status : error.message, retry }
  }
  // 未知失败默认停止，避免解析、参考图或图片解码错误重复触发生图计费。
  const retry =
    error instanceof Error &&
    (error.name === 'TimeoutError' ||
      ('code' in error && networkErrors.has(String(error.code))))
  return { code: 'COVER_FAILED', retry }
}

type Outcome = { path: string } | { failure: ReturnType<typeof coverFailure> }

// 返回 true 表示文件已归菜品所有。失去租约、已上传照片、菜谱有变时不能覆盖。
export function settleCover(
  db: Connection,
  task: CoverTask,
  result: Outcome,
  now: number,
) {
  return db.transaction(
    (tx) => {
      if (!tx.select().from(jobs).where(owned(task)).get()) return false
      const original = task.dish
      const dish = tx
        .select()
        .from(dishes)
        .where(eq(dishes.id, original.id))
        .get()
      if (!dish || dish.imagePath || dish.status === 'archived') {
        tx.delete(jobs).where(owned(task)).run()
        return false
      }
      // 成功写入图片时 dishes 表自身会通知所有相关页面。
      if (
        dish.name !== original.name ||
        dish.description !== original.description ||
        dish.instructions?.slice(0, COVER_RECIPE_LIMIT) !==
          original.instructions?.slice(0, COVER_RECIPE_LIMIT) ||
        JSON.stringify(dish.tags) !== JSON.stringify(original.tags)
      ) {
        tx.update(jobs)
          .set({
            status: 'pending',
            attempts: 0,
            availableAt: now,
            startedAt: null,
            leaseToken: null,
            lastError: null,
          })
          .where(owned(task))
          .run()
        tx.run(bumpCoverRevision)
        return false
      }
      if ('failure' in result) {
        const delay = result.failure.retry && RETRY_SECONDS[task.attempts - 1]
        tx.update(jobs)
          .set({
            status: delay ? 'pending' : 'failed',
            availableAt: now + (delay || 0),
            startedAt: null,
            leaseToken: null,
            lastError: result.failure.code,
          })
          .where(owned(task))
          .run()
        tx.run(bumpCoverRevision)
        return false
      }
      const attached =
        tx
          .update(dishes)
          .set({ imagePath: result.path })
          .where(and(eq(dishes.id, dish.id), isNull(dishes.imagePath)))
          .run().changes === 1
      tx.delete(jobs).where(owned(task)).run()
      return attached
    },
    { behavior: 'immediate' },
  )
}
