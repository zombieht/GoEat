'use server'

import { revalidatePath } from 'next/cache'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/lib/db/client'
import { notifyChannels } from '@/lib/db/schema'
import { getCurrentUser } from '@/lib/auth/user'
import { setSettings, getSettings } from '@/lib/settings'
import { getT } from '@/lib/i18n/server'
import {
  encryptChannelUrl,
  resolveChannelUrl,
  validateChannelEndpoint,
} from '@/lib/notify/credentials'
import { NOTIFY_CHANNEL_TYPES, NOTIFY_EVENTS } from '@/lib/notify/events'
import { validChannelUrl } from '@/lib/notify/format'
import { recordChannelResult, sendToChannel } from '@/lib/notify/dispatch'
import { getNotifyConfig, NOTIFY_SETTING_KEYS } from '@/lib/notify/settings'
import { fmtTime, nowSec, todayLocal } from '@/lib/time'

export type ActionResult = { ok: true } | { ok: false; error: string }

async function guard(): Promise<ActionResult> {
  const t = await getT()
  const me = await getCurrentUser()
  if (!me) return { ok: false, error: t('err.loginRequired') }
  if (!me.isAdmin) return { ok: false, error: t('err.adminRequired') }
  return { ok: true }
}

const channelSchema = z.object({
  name: z.string().trim().min(1).max(20),
  type: z.enum(NOTIFY_CHANNEL_TYPES),
  url: z.string().trim().max(1000),
  allowPrivateNetwork: z.boolean().default(false),
  enabled: z.boolean(),
  events: z.array(z.enum(NOTIFY_EVENTS)).max(NOTIFY_EVENTS.length),
})

export type ChannelInput = z.input<typeof channelSchema>

/** 新增或修改渠道（id 为空 = 新增；编辑时 url 留空表示保留原加密地址） */
export async function saveNotifyChannel(
  id: string | null,
  input: ChannelInput,
): Promise<ActionResult> {
  const g = await guard()
  if (!g.ok) return g
  const t = await getT()
  const parsed = channelSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: t('notify.err.invalid') }

  const { name, type, url: rawUrl, allowPrivateNetwork, enabled } = parsed.data
  const events = [...new Set(parsed.data.events)]

  if (id) {
    const existing = db
      .select()
      .from(notifyChannels)
      .where(eq(notifyChannels.id, id))
      .get()
    if (!existing) return { ok: false, error: t('notify.err.invalid') }

    let encryptedUrl = existing.encryptedUrl
    let clearLastError = false
    if (rawUrl) {
      const checked = validateChannelEndpoint(rawUrl, allowPrivateNetwork)
      if (!checked.ok) {
        return {
          ok: false,
          error: t(
            checked.code === 'unsafe' ? 'notify.err.unsafeUrl' : 'notify.err.url',
          ),
        }
      }
      try {
        encryptedUrl = encryptChannelUrl(id, checked.url)
      } catch {
        return { ok: false, error: t('err.llmKeyUnavailable') }
      }
      clearLastError = true
    } else {
      // 未输入新地址时，校验已有地址是否满足新的安全开关要求。
      const resolved = resolveChannelUrl(existing)
      if (!resolved.ok) {
        return {
          ok: false,
          error: t(
            resolved.unavailable ? 'err.llmKeyUnavailable' : 'notify.err.url',
          ),
        }
      }
      const checked = validateChannelEndpoint(resolved.url, allowPrivateNetwork)
      if (!checked.ok) {
        return {
          ok: false,
          error: t(
            checked.code === 'unsafe' ? 'notify.err.unsafeUrl' : 'notify.err.url',
          ),
        }
      }
      if (!encryptedUrl) {
        try {
          encryptedUrl = encryptChannelUrl(id, checked.url)
        } catch {
          return { ok: false, error: t('err.llmKeyUnavailable') }
        }
      }
    }

    db.update(notifyChannels)
      .set({
        name,
        type,
        url: '',
        encryptedUrl,
        allowPrivateNetwork,
        enabled,
        events,
        ...(clearLastError ? { lastError: null } : {}),
      })
      .where(eq(notifyChannels.id, id))
      .run()
  } else {
    if (!rawUrl) return { ok: false, error: t('notify.err.url') }
    const checked = validateChannelEndpoint(rawUrl, allowPrivateNetwork)
    if (!checked.ok) {
      return {
        ok: false,
        error: t(
          checked.code === 'unsafe' ? 'notify.err.unsafeUrl' : 'notify.err.url',
        ),
      }
    }
    const newId = crypto.randomUUID()
    let encryptedUrl: string
    try {
      encryptedUrl = encryptChannelUrl(newId, checked.url)
    } catch {
      return { ok: false, error: t('err.llmKeyUnavailable') }
    }
    db.insert(notifyChannels)
      .values({
        id: newId,
        name,
        type,
        url: '',
        encryptedUrl,
        allowPrivateNetwork,
        enabled,
        events,
      })
      .run()
  }

  revalidatePath('/admin')
  return { ok: true }
}

export async function deleteNotifyChannel(id: string): Promise<ActionResult> {
  const g = await guard()
  if (!g.ok) return g
  db.delete(notifyChannels).where(eq(notifyChannels.id, id)).run()
  revalidatePath('/admin')
  return { ok: true }
}

/** 发一条测试消息（支持填新地址测试，也支持对已保存渠道留空地址直接测试） */
export async function testNotifyChannel(input: {
  id?: string | null
  type: ChannelInput['type']
  url: string
  allowPrivateNetwork?: boolean
}): Promise<ActionResult> {
  const g = await guard()
  if (!g.ok) return g
  const t = await getT()
  if (!NOTIFY_CHANNEL_TYPES.includes(input.type))
    return { ok: false, error: t('notify.err.invalid') }

  const allowPrivateNetwork = Boolean(input.allowPrivateNetwork)
  let targetUrl = input.url.trim()
  if (!targetUrl && input.id) {
    const existing = db
      .select()
      .from(notifyChannels)
      .where(eq(notifyChannels.id, input.id))
      .get()
    if (!existing) return { ok: false, error: t('notify.err.invalid') }
    const resolved = resolveChannelUrl(existing)
    if (!resolved.ok) {
      return {
        ok: false,
        error: t(
          resolved.unavailable ? 'err.llmKeyUnavailable' : 'notify.err.url',
        ),
      }
    }
    targetUrl = resolved.url
  }

  const checked = validateChannelEndpoint(targetUrl, allowPrivateNetwork)
  if (!checked.ok) {
    return {
      ok: false,
      error: t(
        checked.code === 'unsafe' ? 'notify.err.unsafeUrl' : 'notify.err.url',
      ),
    }
  }

  const s = getSettings()
  const cfg = getNotifyConfig()
  const now = nowSec()
  const err = await sendToChannel(
    { type: input.type, url: checked.url, allowPrivateNetwork },
    'test',
    {
      locale: cfg.locale,
      familyName: s.familyName,
      meal: {
        id: 'test',
        title: null,
        mealType: 'dinner',
        date: todayLocal(s.timezone),
        diningTime: fmtTime(now, s.timezone),
        deadline: fmtTime(now, s.timezone),
      },
      dishes: [],
      cookName: null,
      link: cfg.baseUrl || null,
    },
  )
  if (input.id && !input.url.trim()) {
    recordChannelResult(input.id, err)
    revalidatePath('/admin')
  }
  return err
    ? { ok: false, error: t('notify.err.send', { reason: err }) }
    : { ok: true }
}

const configSchema = z.object({
  baseUrl: z.string().trim().max(300),
  deadlineMinutes: z.number().int().min(5).max(720),
  locale: z.enum(['zh', 'en']),
})

export async function updateNotifyConfig(
  input: z.infer<typeof configSchema>,
): Promise<ActionResult> {
  const g = await guard()
  if (!g.ok) return g
  const t = await getT()
  const parsed = configSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: t('notify.err.invalid') }
  let baseUrl = ''
  if (parsed.data.baseUrl) {
    const u = validChannelUrl(parsed.data.baseUrl)
    if (!u) return { ok: false, error: t('notify.err.url') }
    baseUrl = u.replace(/\/+$/, '')
  }
  setSettings([
    [NOTIFY_SETTING_KEYS.baseUrl, baseUrl],
    [NOTIFY_SETTING_KEYS.deadlineMinutes, String(parsed.data.deadlineMinutes)],
    [NOTIFY_SETTING_KEYS.locale, parsed.data.locale],
  ])
  revalidatePath('/admin')
  return { ok: true }
}
