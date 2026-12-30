'use server'

import { z } from 'zod'
import sharp from 'sharp'
import { revalidatePath } from 'next/cache'
import { getCurrentUser } from '@/lib/auth/user'
import { getT, getLocale } from '@/lib/i18n/server'
import { getSettings } from '@/lib/settings'
import { todayLocal } from '@/lib/time'
import { getStoredLlmConfig } from '@/lib/llm/settings'
import { chatJson } from '@/lib/llm/client'
import { RECIPE_LLM_TIMEOUT_MS } from '@/lib/llm/timeouts'
import { parseQuickPantryInput } from '@/lib/pantry-quick'
import {
  pantryVisionPrompt,
  parsePantryVisionOutput,
} from '@/lib/pantry-vision'
import { normalizePantryInput, PANTRY_LOCATIONS, type PantryInput } from '@/lib/pantry'
import {
  upsertPantryBatch,
  restockIfEmpty,
  clearPantryItems,
  createPantryItem,
  deletePantryItem,
  updatePantryItem,
} from '@/lib/services/pantry'

export type ActionResult = { ok: true } | { ok: false; error: string }

/** 新增或修改一条库存（id 为空 = 新增） */
export async function savePantryItem(
  id: string | null,
  raw: Record<string, unknown>,
): Promise<ActionResult> {
  const t = await getT()
  const me = await getCurrentUser()
  if (!me) return { ok: false, error: t('err.loginRequired') }
  const input = normalizePantryInput(raw)
  if (!input.ok) return { ok: false, error: t(`pantry.err.${input.error}`) }
  if (id) {
    if (!updatePantryItem(id, input.value))
      return { ok: false, error: t('pantry.err.notFound') }
  } else {
    createPantryItem(input.value, me.id)
  }
  refreshPantry()
  return { ok: true }
}

/** 「用完了」：数量归 0 但保留条目（常备的调料、食材下次补货直接 +） */
export async function markPantryUsedUp(id: string): Promise<ActionResult> {
  const t = await getT()
  const me = await getCurrentUser()
  if (!me) return { ok: false, error: t('err.loginRequired') }
  if (!updatePantryItem(id, { quantity: 0 }))
    return { ok: false, error: t('pantry.err.notFound') }
  refreshPantry()
  return { ok: true }
}

export async function removePantryItem(id: string): Promise<ActionResult> {
  const t = await getT()
  const me = await getCurrentUser()
  if (!me) return { ok: false, error: t('err.loginRequired') }
  deletePantryItem(id)
  refreshPantry()
  return { ok: true }
}

const clearScope = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('stale') }),
  z.strictObject({
    mode: z.literal('locations'),
    locations: z.array(z.enum(PANTRY_LOCATIONS)).min(1),
  }),
  z.strictObject({ mode: z.literal('all') }),
])

export async function clearPantry(
  input: unknown,
): Promise<{ ok: true; deleted: number } | { ok: false; error: string }> {
  const t = await getT()
  if (!(await getCurrentUser()))
    return { ok: false, error: t('err.loginRequired') }
  const parsed = clearScope.safeParse(input)
  if (!parsed.success) return { ok: false, error: t('pantry.clearInvalid') }
  const deleted = clearPantryItems(parsed.data, todayLocal(getSettings().timezone))
  refreshPantry()
  return { ok: true, deleted }
}

function refreshPantry() {
  revalidatePath('/pantry')
  revalidatePath('/home')
}

type BatchResult =
  | { ok: true; added: number; updated: number }
  | { ok: false; error: string }

async function saveBatch(
  parse: (today: string) => PantryInput[],
): Promise<BatchResult> {
  const t = await getT()
  const me = await getCurrentUser()
  if (!me) return { ok: false, error: t('err.loginRequired') }
  const today = todayLocal(getSettings().timezone)
  const items = parse(today)
  if (!items.length) return { ok: false, error: t('pantry.quickEmpty') }
  const { added, updated } = upsertPantryBatch(items, me.id, today)
  refreshPantry()
  return { ok: true, added, updated }
}

export async function quickAddPantry(text: string): Promise<BatchResult> {
  return saveBatch((today) =>
    typeof text === 'string' && text.length <= 8192
      ? parseQuickPantryInput(text, today)
      : [],
  )
}

export async function batchSavePantry(
  rawItems: Record<string, unknown>[],
): Promise<BatchResult> {
  return saveBatch(() => {
    if (!Array.isArray(rawItems)) return []
    return rawItems.slice(0, 30).flatMap((raw) => {
      if (!raw || typeof raw !== 'object' || typeof raw.name !== 'string')
        return []
      const input = normalizePantryInput(raw)
      return input.ok ? [input.value] : []
    })
  })
}

export async function restockPantryItem(id: string): Promise<ActionResult> {
  const t = await getT()
  if (!(await getCurrentUser()))
    return { ok: false, error: t('err.loginRequired') }
  if (!restockIfEmpty(id, todayLocal(getSettings().timezone)))
    return { ok: false, error: t('pantry.err.notFound') }
  refreshPantry()
  return { ok: true }
}

const scanning = new Set<string>()

export async function recognizePantryImages(
  form: FormData,
): Promise<{ ok: true; items: PantryInput[] } | { ok: false; error: string }> {
  const t = await getT()
  const me = await getCurrentUser()
  if (!me) return { ok: false, error: t('err.loginRequired') }
  const config = getStoredLlmConfig()
  if (!config.enabled || !config.visionEnabled)
    return { ok: false, error: t('dishform.disabled') }
  if (scanning.has(me.id)) return { ok: false, error: t('dishform.busy') }
  const failed = { ok: false, error: t('pantry.scanFailed') } as const
  const files = form.getAll('images')
  if (!files.length || files.length > 4) return failed
  scanning.add(me.id)
  try {
    const images: string[] = []
    for (const file of files) {
      if (!(file instanceof File) || !file.size || file.size > 5 * 1024 * 1024)
        return failed
      const image = sharp(Buffer.from(await file.arrayBuffer()), {
        limitInputPixels: 16_000_000,
      })
      const { format } = await image.metadata()
      if (!['jpeg', 'png', 'webp'].includes(format)) return failed
      const jpeg = await image
        .rotate()
        .resize(2048, 2048, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 88 })
        .toBuffer()
      images.push('data:image/jpeg;base64,' + jpeg.toString('base64'))
    }
    const today = todayLocal(getSettings().timezone)
    const raw = await chatJson(config, {
      ...pantryVisionPrompt(today, await getLocale()),
      images,
      jsonMode: true,
      maxTokens: 4800,
      timeoutMs: RECIPE_LLM_TIMEOUT_MS,
      temperature: 0,
    })
    const items = parsePantryVisionOutput(raw, today)
    return items.length
      ? { ok: true, items }
      : { ok: false, error: t('pantry.scanEmpty') }
  } catch {
    return failed
  } finally {
    scanning.delete(me.id)
  }
}
