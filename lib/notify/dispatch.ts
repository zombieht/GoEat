import 'server-only'
import * as http from 'node:http'
import * as https from 'node:https'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { notifyChannels, type NotifyChannel } from '@/lib/db/schema'
import { getMealDetail } from '@/lib/meals'
import { createPinnedLookup } from '@/lib/net/pinned-lookup'
import { groupOrders, notifyOrderLabel } from '@/lib/order-groups'
import { getSettings } from '@/lib/settings'
import { fmtTime, nowSec } from '@/lib/time'
import { resolveChannelUrl, validateChannelEndpoint } from './credentials'
import type { NotifyEvent } from './events'
import {
  buildMessage,
  buildRequest,
  responseError,
  type NotifyContext,
} from './format'
import { getNotifyConfig } from './settings'

const SEND_TIMEOUT_MS = 10_000
const MAX_RESPONSE_BYTES = 16 * 1024

function mealLink(baseUrl: string, mealId: string): string | null {
  if (!baseUrl) return null
  try {
    return new URL(`/meals/${mealId}`, baseUrl).toString()
  } catch {
    return null
  }
}

/** 组装一顿饭的推送上下文（含按菜聚合的点菜情况） */
export function mealContext(mealId: string, includeNotes = false): NotifyContext | null {
  const detail = getMealDetail(mealId)
  if (!detail) return null
  const { meal, cook, orders } = detail
  const tz = getSettings().timezone
  const cfg = getNotifyConfig()
  return {
    locale: cfg.locale,
    familyName: getSettings().familyName,
    meal: {
      id: meal.id,
      title: meal.title,
      mealType: meal.mealType,
      date: meal.date,
      diningTime: fmtTime(meal.diningTime, tz),
      deadline: fmtTime(meal.orderDeadline, tz),
      minutesLeft: Math.max(0, Math.round((meal.orderDeadline - nowSec()) / 60)),
    },
    dishes: groupOrders(orders).map(({ dish, people }) => ({
      name: dish.dishName,
      total: 1,
      people: people.map((p) => p.userName),
      ...(includeNotes && people.some((p) => p.note)
        ? {
            labels: people.map((p) => notifyOrderLabel(p, cfg.locale === 'zh')),
          }
        : {}),
    })),
    cookName: cook?.name ?? null,
    link: mealLink(cfg.baseUrl, meal.id),
  }
}

async function postWebhook(
  endpoint: URL,
  headers: Record<string, string>,
  body: string,
  allowPrivateNetwork: boolean,
): Promise<{ status: number; text: string }> {
  const lookup = await createPinnedLookup(endpoint, { allowPrivateNetwork })
  const transport = endpoint.protocol === 'https:' ? https : http
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (err?: Error, res?: { status: number; text: string }) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (err) reject(err)
      else resolve(res!)
    }

    const request = transport.request(
      endpoint,
      {
        method: 'POST',
        agent: false,
        lookup,
        headers: {
          ...headers,
          'Content-Length': Buffer.byteLength(body),
        },
      },
      (response) => {
        const status = response.statusCode ?? 0
        const chunks: Buffer[] = []
        let size = 0
        response.on('data', (chunk: Buffer) => {
          if (size >= MAX_RESPONSE_BYTES) return
          const remain = MAX_RESPONSE_BYTES - size
          const slice =
            chunk.length > remain ? chunk.subarray(0, remain) : chunk
          chunks.push(slice)
          size += slice.length
        })
        response.on('end', () =>
          finish(undefined, {
            status,
            text: Buffer.concat(chunks, size).toString('utf8').slice(0, 2000),
          }),
        )
        response.on('error', (error) => finish(error))
      },
    )

    request.on('error', (error) => finish(error))
    request.setTimeout(SEND_TIMEOUT_MS, () => {
      const err = new Error('timeout')
      err.name = 'TimeoutError'
      request.destroy(err)
    })
    const timer = setTimeout(() => {
      const err = new Error('timeout')
      err.name = 'TimeoutError'
      request.destroy(err)
    }, SEND_TIMEOUT_MS)
    request.end(body)
  })
}

/** 记录渠道最近一次发送结果，便于管理界面排查失效的 Webhook。 */
export function recordChannelResult(id: string, err: string | null): void {
  db.update(notifyChannels)
    .set({
      lastSentAt: nowSec(),
      lastError: err ? err.slice(0, 300) : null,
    })
    .where(eq(notifyChannels.id, id))
    .run()
}

/** 发到一个渠道；成功返回 null，失败返回原因 */
export async function sendToChannel(
  channel: Pick<NotifyChannel, 'type' | 'url'> & {
    allowPrivateNetwork?: boolean
  },
  event: NotifyEvent | 'test',
  ctx: NotifyContext,
): Promise<string | null> {
  const allowPrivate = Boolean(channel.allowPrivateNetwork)
  const checked = validateChannelEndpoint(channel.url, allowPrivate)
  if (!checked.ok) {
    return checked.code === 'unsafe'
      ? 'blocked non-HTTPS or private network endpoint'
      : 'invalid url'
  }
  const msg = buildMessage(event, ctx)
  const req = buildRequest(channel.type, checked.url, msg, event, ctx)
  try {
    const endpoint = new URL(req.url)
    const { status, text } = await postWebhook(
      endpoint,
      req.headers,
      req.body,
      allowPrivate,
    )
    if (status >= 300 && status < 400) return `HTTP ${status} redirect blocked`
    if (status < 200 || status >= 300)
      return `HTTP ${status}${text ? `: ${text.slice(0, 120)}` : ''}`
    return responseError(channel.type, text)
  } catch (error) {
    return (error as Error).name === 'TimeoutError'
      ? 'timeout'
      : (error as Error).message || 'network error'
  }
}

/** 把一个饭局事件推送到所有订阅了它的渠道（失败只记日志和状态，不影响主流程） */
export async function notifyMeal(
  event: NotifyEvent,
  mealId: string,
): Promise<void> {
  const channels = db
    .select()
    .from(notifyChannels)
    .where(eq(notifyChannels.enabled, true))
    .all()
    .filter((c) => c.events.includes(event))
  if (channels.length === 0) return
  const ctx = mealContext(mealId, event === 'cooking')
  if (!ctx) return
  // 点菜结束但没人点：不打扰（自动饭局没人用时会很吵）
  if (event === 'cooking' && ctx.dishes.length === 0) return
  await Promise.all(
    channels.map(async (c) => {
      const resolved = resolveChannelUrl(c)
      if (!resolved.ok) {
        const reason = resolved.unavailable
          ? 'encryption key unavailable'
          : 'missing url'
        recordChannelResult(c.id, reason)
        console.warn(`[notify] ${c.name} (${c.type}) ${event} 失败：${reason}`)
        return
      }
      const err = await sendToChannel(
        {
          type: c.type,
          url: resolved.url,
          allowPrivateNetwork: c.allowPrivateNetwork,
        },
        event,
        ctx,
      )
      recordChannelResult(c.id, err)
      if (err)
        console.warn(`[notify] ${c.name} (${c.type}) ${event} 失败：${err}`)
    }),
  )
}

/** 不阻塞调用方的推送 */
export function notifyMealInBackground(
  event: NotifyEvent,
  mealId: string,
): void {
  void notifyMeal(event, mealId).catch((e) =>
    console.error('[notify] dispatch failed', e),
  )
}
