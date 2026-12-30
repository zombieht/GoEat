'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { mealSchedules, users } from '@/lib/db/schema'
import { getCurrentUser, getUserById } from '@/lib/auth/user'
import { hashPassword } from '@/lib/auth/password'
import { clearLoginFailures } from '@/lib/auth/rate-limit'
import { createSession } from '@/lib/auth/session'
import { isValidTime } from '@/lib/date-input'
import { deleteImage } from '@/lib/images'
import { wakeCoverWorker } from '@/lib/services/dish-cover'
import { getSettingsMap, setSettings } from '@/lib/settings'
import { getT } from '@/lib/i18n/server'
import {
  buildLlmSettingUpdates,
  PROVIDERS,
  type ModelKind,
  type StoredLlmConfig,
  toPublicLlmConfig,
  type LlmConfigInput,
  type PublicLlmConfig,
} from '@/lib/llm/config'
import { discoverLlmModels as fetchLlmModels } from '@/lib/llm/models'
import {
  isGeminiImageModel,
  isSpecializedGeminiModel,
} from '@/lib/llm/model-list'
import { chatJson } from '@/lib/llm/client'
import { formatLlmError, llmDiscoveryErrorKey } from '@/lib/llm/discovery-error'
import { modelSettings, readModelConfig } from '@/lib/llm/settings'
import type { User } from '@/lib/db/schema'

export type ActionResult = { ok: true } | { ok: false; error: string }

export async function requireAdminUser(): Promise<
  | { ok: true; me: Pick<User, 'id' | 'sessionVersion'> }
  | { ok: false; error: string }
> {
  const t = await getT()
  const me = await getCurrentUser()
  if (!me) return { ok: false, error: t('err.loginRequired') }
  if (!me.isAdmin) return { ok: false, error: t('err.adminRequired') }
  return { ok: true, me: { id: me.id, sessionVersion: me.sessionVersion } }
}

export async function updateFamilySettings(input: {
  familyName: string
  shoppingEnabled: boolean
  registrationOpen: boolean
  joinCode: string
}): Promise<ActionResult> {
  const t = await getT()
  const r = await requireAdminUser()
  if (!r.ok) return r

  const familyName = input.familyName.trim().slice(0, 20)
  if (!familyName) return { ok: false, error: t('err.familyNameEmpty') }

  setSettings([
    ['familyName', familyName],
    ['registrationOpen', input.registrationOpen ? '1' : '0'],
    ['joinCode', input.joinCode.trim()],
    ['shoppingEnabled', input.shoppingEnabled === true ? '1' : '0'],
  ])
  revalidatePath('/admin')
  revalidatePath('/login')
  return { ok: true }
}

const llmSettingsSchema = z
  .object({
    kind: z.enum(['text', 'image']),
    provider: z.enum(PROVIDERS),
    baseUrl: z.string().trim().max(500),
    model: z.string().trim().max(200),
    visionEnabled: z.boolean().optional(),
    generateEnabled: z.boolean().optional(),
    recommendEnabled: z.boolean().optional(),
    apiKey: z.string().max(500),
    enabled: z.boolean(),
    allowPrivateNetwork: z.boolean(),
  })
  .refine((input) => input.kind !== 'image' || input.provider !== 'deepseek')

type ModelInput = LlmConfigInput & { kind: ModelKind }

function parseModel(input: ModelInput) {
  const parsed = llmSettingsSchema.safeParse(input)
  if (!parsed.success) return null
  const { kind, ...data } = parsed.data
  try {
    const values = getSettingsMap()
    const existing = readModelConfig(kind, values)
    const other = readModelConfig(kind === 'text' ? 'image' : 'text', values)
    if (existing.keyUnavailable || other.keyUnavailable) return 'keyUnavailable'
    return buildLlmSettingUpdates(existing, data, kind)
  } catch {
    return null
  }
}

function modelError(kind: ModelKind, config: StoredLlmConfig) {
  const hostname = new URL(config.baseUrl).hostname
  if (!config.model) return 'err.llmConfigInvalid'
  if (hostname === 'generativelanguage.googleapis.com') {
    if (kind === 'text' && isSpecializedGeminiModel(config.model))
      return 'admin.geminiChatRequired'
    if (kind === 'image' && !isGeminiImageModel(config.model))
      return 'admin.imageRequired'
  }
  if (
    !config.apiKey &&
    [
      'generativelanguage.googleapis.com',
      'api.openai.com',
      'api.deepseek.com',
    ].includes(hostname)
  )
    return 'admin.keyRequired'
  return null
}

export async function testLlmConnection(
  input: ModelInput,
): Promise<ActionResult> {
  const admin = await requireAdminUser()
  if (!admin.ok) return admin
  const t = await getT()
  const config = parseModel(input)
  if (config === 'keyUnavailable')
    return { ok: false, error: t('err.llmKeyUnavailable') }
  if (!config) return { ok: false, error: t('err.llmConfigInvalid') }
  const error = modelError(input.kind, config)
  if (error) return { ok: false, error: t(error) }
  try {
    if (input.kind === 'image') {
      const ids = await fetchLlmModels(config, 'image')
      return ids.includes(config.model) ||
        ids.includes(config.model.replace(/^models\//, ''))
        ? { ok: true }
        : { ok: false, error: t('admin.imageUnavailable') }
    }
    const options = {
      system: 'Reply with OK.',
      user: 'Connection test',
      maxTokens: 128,
      timeoutMs: 15000,
    }
    const target = { ...config, enabled: true }
    const answer = await chatJson(target, options)
    if (!answer.trim()) throw new Error('EMPTY_REPLY')
    if (config.visionEnabled) {
      const sharp = (await import('sharp')).default
      const png = await sharp({
        create: { width: 128, height: 128, channels: 3, background: '#35934b' },
      })
        .png()
        .toBuffer()
      const result = await chatJson(target, {
        ...options,
        images: ['data:image/png;base64,' + png.toString('base64')],
        system:
          'Answer with the dominant color of the image in one English word.',
      })
      if (!/\bgreen\b/i.test(result))
        return { ok: false, error: t('admin.visionTestFailed') }
    }
    return { ok: true }
  } catch (error) {
    const key = llmDiscoveryErrorKey(error)
    const fallbackKey =
      input.kind === 'image' || key !== 'err.llmModelsFailed'
        ? key
        : 'admin.testFailed'
    return {
      ok: false,
      error: formatLlmError(t(fallbackKey), error),
    }
  }
}

export async function updateLlmSettings(
  input: ModelInput,
): Promise<
  { ok: true; config: PublicLlmConfig } | { ok: false; error: string }
> {
  const t = await getT()
  const admin = await requireAdminUser()
  if (!admin.ok) return admin
  const config = parseModel(input)
  if (config === 'keyUnavailable')
    return { ok: false, error: t('err.llmKeyUnavailable') }
  if (!config) return { ok: false, error: t('err.llmConfigInvalid') }
  const error = modelError(input.kind, config)
  if (config.enabled && error) return { ok: false, error: t(error) }
  let entries: [string, string][]
  try {
    entries = modelSettings(input.kind, config)
  } catch {
    return { ok: false, error: t('err.llmKeyUnavailable') }
  }
  setSettings(entries)
  if (input.kind === 'image' && config.enabled) wakeCoverWorker()
  revalidatePath('/admin')
  return { ok: true, config: toPublicLlmConfig(config) }
}

export async function discoverLlmModels(
  input: ModelInput,
): Promise<{ ok: true; models: string[] } | { ok: false; error: string }> {
  const t = await getT()
  const admin = await requireAdminUser()
  if (!admin.ok) return admin
  const config = parseModel(input)
  if (config === 'keyUnavailable')
    return { ok: false, error: t('err.llmKeyUnavailable') }
  if (!config) return { ok: false, error: t('err.llmConfigInvalid') }
  try {
    const models = await fetchLlmModels(config, input.kind)
    return { ok: true, models }
  } catch (error) {
    return {
      ok: false,
      error: formatLlmError(t(llmDiscoveryErrorKey(error)), error),
    }
  }
}

const scheduleSchema = z.object({
  name: z.string().trim().min(1).max(20),
  mealType: z.enum(['breakfast', 'lunch', 'dinner']),
  enabled: z.boolean(),
  diningTime: z.string().refine(isValidTime),
  createLeadHours: z.number().int().min(0).max(72),
  deadlineLeadMinutes: z.number().int().min(0).max(1440),
  weekdays: z
    .array(z.number().int().min(0).max(6))
    .transform((days) => [...new Set(days)]),
}).refine((d) => d.createLeadHours * 60 > d.deadlineLeadMinutes, {
  path: ['scheduleLead'],
})

export type ScheduleInput = z.infer<typeof scheduleSchema>

export async function createSchedule(): Promise<
  { ok: true; id: string } | { ok: false; error: string }
> {
  const r = await requireAdminUser()
  if (!r.ok) return r
  const t = await getT()
  const row = db
    .insert(mealSchedules)
    .values({
      name: t('schedule.defaultName'),
      mealType: 'dinner',
      enabled: true,
      diningTime: '18:00',
      createLeadHours: 10,
      deadlineLeadMinutes: 120,
      weekdays: [0, 1, 2, 3, 4, 5, 6],
    })
    .returning()
    .get()
  revalidatePath('/admin')
  return { ok: true, id: row.id }
}

export async function updateSchedule(
  id: string,
  input: ScheduleInput,
): Promise<ActionResult> {
  const t = await getT()
  const r = await requireAdminUser()
  if (!r.ok) return r

  const parsed = scheduleSchema.safeParse(input)
  if (!parsed.success) {
    const field = parsed.error.issues[0].path[0]
    if (field === 'scheduleLead') return { ok: false, error: t('err.scheduleLeadInvalid') }
    return {
      ok: false,
      error: field === 'name' ? t('err.scheduleName') : t('err.timeFmt'),
    }
  }

  db.update(mealSchedules)
    .set(parsed.data)
    .where(eq(mealSchedules.id, id))
    .run()
  revalidatePath('/admin')
  return { ok: true }
}

export async function deleteSchedule(id: string): Promise<ActionResult> {
  const r = await requireAdminUser()
  if (!r.ok) return r
  db.delete(mealSchedules).where(eq(mealSchedules.id, id)).run()
  revalidatePath('/admin')
  return { ok: true }
}

export async function setMemberAdmin(
  userId: string,
  isAdmin: boolean,
): Promise<ActionResult> {
  const t = await getT()
  const r = await requireAdminUser()
  if (!r.ok) return r
  if (userId === r.me.id && !isAdmin)
    return { ok: false, error: t('err.cantDemoteSelf') }
  const user = db
    .update(users)
    .set({ isAdmin, sessionVersion: sql`${users.sessionVersion} + 1` })
    .where(eq(users.id, userId))
    .returning()
    .get()
  if (!user) return { ok: false, error: t('err.memberNotFound') }
  if (user.id === r.me.id) {
    await createSession({
      userId: user.id,
      name: user.name,
      isAdmin: user.isAdmin,
      sv: user.sessionVersion,
    })
  }
  revalidatePath('/admin')
  return { ok: true }
}

/** 管理员只能重置其他成员的密码，自己的密码需验证原密码。 */
export async function resetMemberPin(
  userId: string,
  newPin: string,
): Promise<ActionResult> {
  const t = await getT()
  const r = await requireAdminUser()
  if (!r.ok) return r
  if (userId === r.me.id) return { ok: false, error: t('err.cantResetSelf') }
  if (typeof newPin !== 'string' || !/^\d{6}$/.test(newPin))
    return { ok: false, error: t('err.pin6') }
  if (!getUserById(userId)) return { ok: false, error: t('err.memberNotFound') }

  const passwordHash = await hashPassword(newPin)
  // 哈希计算期间管理员也可能被降权或撤销会话。
  const admin = getUserById(r.me.id)
  if (!admin?.isAdmin || admin.sessionVersion !== r.me.sessionVersion)
    return { ok: false, error: t('err.loginRequired') }
  const target = db
    .update(users)
    .set({ passwordHash, sessionVersion: sql`${users.sessionVersion} + 1` })
    .where(eq(users.id, userId))
    .returning({ name: users.name })
    .get()
  if (!target) return { ok: false, error: t('err.memberNotFound') }
  clearLoginFailures(target.name)
  return { ok: true }
}

export async function runScheduleNow(): Promise<
  | { ok: true; created: number; started: number; finished: number }
  | { ok: false; error: string }
> {
  const r = await requireAdminUser()
  if (!r.ok) return r
  const { tick } = await import('@/lib/scheduler')
  const res = tick()
  revalidatePath('/meals')
  revalidatePath('/home')
  return { ok: true, ...res }
}

export async function removeMember(userId: string): Promise<ActionResult> {
  const t = await getT()
  const r = await requireAdminUser()
  if (!r.ok) return r
  if (userId === r.me.id) return { ok: false, error: t('err.cantRemoveSelf') }
  // 在同一条语句中取回被删记录的头像，避免误删并发更新后的文件。
  const target = db
    .delete(users)
    .where(eq(users.id, userId))
    .returning({ avatarPath: users.avatarPath })
    .get()
  if (!target) return { ok: false, error: t('err.memberNotFound') }
  await deleteImage(target.avatarPath)
  revalidatePath('/admin')
  return { ok: true }
}
