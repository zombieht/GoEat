'use server'

import { cardSchema } from '@/lib/recipe/card-schema'
import { recipeText } from '@/lib/recipe/card'
import { revalidatePath } from 'next/cache'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { dishes, orders } from '@/lib/db/schema'
import { needsCover, wakeCoverWorker } from '@/lib/services/dish-cover'
import { syncCoverJob } from '@/lib/services/cover-queue'
import { nowSec } from '@/lib/time'
import { getCurrentUser } from '@/lib/auth/user'
import { saveImage, deleteImage, fileToBuffer } from '@/lib/images'
import { getT, type TFn } from '@/lib/i18n/server'
export type ActionResult =
  | { ok: true; coverPending?: boolean }
  | { ok: false; error: string; duplicate?: boolean }

function parseTags(raw: FormDataEntryValue | null): string[] {
  if (!raw) return []
  return String(raw)
    .split(/[,，\s]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 6)
}

function imageError(t: TFn, e: unknown): string {
  return (e as Error).message === 'IMAGE_TOO_LARGE'
    ? t('err.imageTooLarge')
    : t('err.imageOnly')
}

function readName(form: FormData, t: TFn): string | { error: string } {
  const name = String(form.get('name') ?? '').trim()
  if (!name) return { error: t('err.dishNameRequired') }
  if (name.length > 30) return { error: t('err.dishNameTooLong') }
  return name
}

function readRecipe(form: FormData) {
  const value = form.get('recipeCard')
  if (!value) return null
  if (typeof value !== 'string' || value.length > 350_000) return false
  try {
    return cardSchema.parse(JSON.parse(value))
  } catch {
    return false
  }
}

export async function createDish(form: FormData): Promise<ActionResult> {
  const t = await getT()
  const me = await getCurrentUser()
  if (!me) return { ok: false, error: t('err.loginRequired') }

  const name = readName(form, t)
  if (typeof name !== 'string') return { ok: false, error: name.error }

  if (
    !form.has('allowDuplicate') &&
    db.select({ id: dishes.id }).from(dishes).where(eq(dishes.name, name)).get()
  ) {
    return { ok: false, error: t('dishform.duplicate'), duplicate: true }
  }

  const description =
    String(form.get('description') ?? '')
      .trim()
      .slice(0, 200) || null
  const recipeCard = readRecipe(form)
  if (recipeCard === false) return { ok: false, error: t('err.saveFailed') }
  const instructions = recipeCard
    ? recipeText(recipeCard)
    : String(form.get('instructions') ?? '')
        .trim()
        .slice(0, 50_000) || null
  const tags = parseTags(form.get('tags'))

  let imagePath: string | null = null
  const file = form.get('image')
  if (file instanceof File && file.size > 0) {
    try {
      imagePath = await saveImage(await fileToBuffer(file), 'dishes')
    } catch (e) {
      return { ok: false, error: imageError(t, e) }
    }
  }

  const id = crypto.randomUUID()
  let coverPending
  try {
    coverPending = db.transaction((tx) => {
      tx.insert(dishes)
        .values({
          id,
          name,
          description,
          instructions,
          recipeCard,
          tags,
          imagePath,
          createdBy: me.id,
        })
        .run()
      return syncCoverJob(tx, id, needsCover(imagePath), nowSec())
    })
  } catch {
    await deleteImage(imagePath)
    return { ok: false, error: t('err.saveFailed') }
  }

  if (coverPending) wakeCoverWorker()
  revalidatePath('/dishes')
  return { ok: true, coverPending }
}

export async function updateDish(
  id: string,
  form: FormData,
): Promise<ActionResult> {
  const t = await getT()
  const me = await getCurrentUser()
  if (!me) return { ok: false, error: t('err.loginRequired') }
  const dish = db.select().from(dishes).where(eq(dishes.id, id)).get()
  if (!dish) return { ok: false, error: t('err.dishNotFound') }
  if (dish.createdBy !== me.id && !me.isAdmin)
    return { ok: false, error: t('err.onlyOwnerDishEdit') }

  const name = readName(form, t)
  if (typeof name !== 'string') return { ok: false, error: name.error }

  const description =
    String(form.get('description') ?? '')
      .trim()
      .slice(0, 200) || null
  const recipeCard = readRecipe(form)
  if (recipeCard === false) return { ok: false, error: t('err.saveFailed') }
  const instructions = recipeCard
    ? recipeText(recipeCard)
    : String(form.get('instructions') ?? '')
        .trim()
        .slice(0, 50_000) || null
  const tags = parseTags(form.get('tags'))

  let previousImagePath = dish.imagePath
  const clearImage = form.get('clearImage') === '1'
  let replacementImagePath: string | null = null
  const file = form.get('image')
  if (file instanceof File && file.size > 0) {
    try {
      replacementImagePath = await saveImage(await fileToBuffer(file), 'dishes')
    } catch (e) {
      return { ok: false, error: imageError(t, e) }
    }
  }

  let coverPending
  try {
    coverPending = db.transaction(
      (tx) => {
        const current = tx
          .select({ imagePath: dishes.imagePath })
          .from(dishes)
          .where(eq(dishes.id, id))
          .get()
        if (!current) throw new Error('DISH_NOT_FOUND')
        previousImagePath = current.imagePath
        const imagePath =
          replacementImagePath ?? (clearImage ? null : current.imagePath)
        tx.update(dishes)
          .set({ name, description, instructions, recipeCard, tags, imagePath })
          .where(eq(dishes.id, id))
          .run()
        return syncCoverJob(tx, id, needsCover(imagePath), nowSec())
      },
      { behavior: 'immediate' },
    )
  } catch {
    await deleteImage(replacementImagePath)
    return { ok: false, error: t('err.saveFailed') }
  }
  wakeCoverWorker()
  if (replacementImagePath || clearImage) await deleteImage(previousImagePath)
  revalidatePath('/dishes')
  return { ok: true, coverPending }
}

export async function setDishStatus(
  id: string,
  status: 'active' | 'archived',
): Promise<ActionResult> {
  const t = await getT()
  const me = await getCurrentUser()
  if (!me) return { ok: false, error: t('err.loginRequired') }
  if (status !== 'active' && status !== 'archived')
    return { ok: false, error: t('err.saveFailed') }
  db.update(dishes).set({ status }).where(eq(dishes.id, id)).run()
  revalidatePath('/dishes')
  return { ok: true }
}

export async function deleteDish(id: string): Promise<ActionResult> {
  const t = await getT()
  const me = await getCurrentUser()
  if (!me) return { ok: false, error: t('err.loginRequired') }
  const dish = db.select().from(dishes).where(eq(dishes.id, id)).get()
  if (!dish) return { ok: true }
  if (dish.createdBy !== me.id && !me.isAdmin)
    return { ok: false, error: t('err.onlyOwnerDishDel') }
  // 点过的菜不真删：orders 外键级联会抹掉历史饭局与贡献墙记录，改为下架保留
  const used = db
    .select({ id: orders.id })
    .from(orders)
    .where(eq(orders.dishId, id))
    .limit(1)
    .get()
  if (used) {
    db.update(dishes).set({ status: 'archived' }).where(eq(dishes.id, id)).run()
    revalidatePath('/dishes')
    return { ok: true }
  }
  db.delete(dishes).where(eq(dishes.id, id)).run()
  if (!dish.imagePath) wakeCoverWorker()
  await deleteImage(dish.imagePath)
  revalidatePath('/dishes')
  return { ok: true }
}
