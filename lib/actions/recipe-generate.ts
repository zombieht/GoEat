'use server'

import sharp from 'sharp'
import { z } from 'zod'
import { getCurrentUser } from '@/lib/auth/user'
import { getT, getLocale } from '@/lib/i18n/server'
import { chatJson } from '@/lib/llm/client'
import { getStoredLlmConfig, getStoredImageConfig } from '@/lib/llm/settings'
import { RECIPE_LLM_TIMEOUT_MS } from '@/lib/llm/timeouts'
import {
  recipePrompt,
  parseLlmRecipeOutput,
  type GeneratedRecipe,
} from '@/lib/recipe/llm'
import { MAX_SCREENSHOTS, MAX_SCREENSHOT_BYTES } from '@/lib/recipe/limits'

const generating = new Set<string>()
const nameSchema = z.object({
  mode: z.literal('name'),
  name: z.string().trim().min(1).max(30),
  people: z.coerce.number().int().min(1).max(20),
  preferences: z.string().trim().max(300),
})

export async function getRecipeFeatures() {
  if (!(await getCurrentUser()))
    return { image: false, name: false, cover: false }
  const config = getStoredLlmConfig()
  return {
    cover: getStoredImageConfig().enabled,
    image: config.enabled && !!config.visionEnabled,
    name: config.enabled && !!config.generateEnabled,
  }
}

async function prepareImages(files: FormDataEntryValue[]) {
  if (!files.length || files.length > MAX_SCREENSHOTS)
    throw new Error('INVALID_COUNT')
  const images: string[] = []
  for (const file of files) {
    if (
      !(file instanceof File) ||
      !file.size ||
      file.size > MAX_SCREENSHOT_BYTES
    )
      throw new Error('INVALID_FILE')
    const image = sharp(Buffer.from(await file.arrayBuffer()), {
      limitInputPixels: 16_000_000,
    })
    const { format } = await image.metadata()
    if (!['jpeg', 'png', 'webp'].includes(format))
      throw new Error('INVALID_FORMAT')
    const jpeg = await image
      .rotate()
      .resize(2048, 2048, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 88 })
      .toBuffer()
    images.push('data:image/jpeg;base64,' + jpeg.toString('base64'))
  }
  return images
}

export async function generateRecipe(
  form: FormData,
): Promise<
  { ok: true; recipe: GeneratedRecipe } | { ok: false; error: string }
> {
  const user = await getCurrentUser()
  const t = await getT()
  if (!user) return { ok: false, error: t('err.loginRequired') }
  if (generating.has(user.id)) return { ok: false, error: t('dishform.busy') }
  const config = getStoredLlmConfig()
  const image = form.get('mode') === 'image'
  if (
    !config.enabled ||
    !(image ? config.visionEnabled : config.generateEnabled)
  )
    return { ok: false, error: t('dishform.disabled') }
  const parsed = image
    ? z
        .object({
          mode: z.literal('image'),
          complete: z.enum(['0', '1']).transform((v) => v === '1'),
        })
        .safeParse(Object.fromEntries(form))
    : nameSchema.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { ok: false, error: t('dishform.invalidInput') }
  generating.add(user.id)
  try {
    const request = parsed.data
    let images
    if (image) {
      try {
        images = await prepareImages(form.getAll('images'))
      } catch {
        return { ok: false, error: t('dishform.invalidImages') }
      }
    }
    const raw = await chatJson(config, {
      ...recipePrompt(request, await getLocale()),
      images,
      maxTokens: 4800,
      timeoutMs: RECIPE_LLM_TIMEOUT_MS,
      temperature: image ? 0 : 0.5,
    })
    try {
      return { ok: true, recipe: parseLlmRecipeOutput(raw, request) }
    } catch {
      return { ok: false, error: t('dishform.invalidResult') }
    }
  } catch {
    return {
      ok: false,
      error: t(image ? 'dishform.visionFailed' : 'dishform.failed'),
    }
  } finally {
    generating.delete(user.id)
  }
}
