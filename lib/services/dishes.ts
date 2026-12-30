import 'server-only'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { dishes, orders, type Dish, type User } from '@/lib/db/schema'
import { deleteImage, saveImage } from '@/lib/images'
import { safeFetchResource } from '@/lib/recipe/fetch'
import { nowSec } from '@/lib/time'
import { syncCoverJob } from './cover-queue'
import { needsCover, wakeCoverWorker } from './dish-cover'
import type { ServiceResult } from './meals'

/** 开放 API 用的菜品读写（与网页表单同样的长度限制） */
export type DishFields = {
  name?: unknown
  description?: unknown
  instructions?: unknown
  tags?: unknown
  imageUrl?: unknown
}

type Normalized = {
  name?: string
  description?: string | null
  instructions?: string | null
  tags?: string[]
}

export function parseTags(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw.map(String)
    : String(raw ?? '').split(/[,，\s]+/)
  const tags = list.map((tag) => tag.trim().slice(0, 20)).filter(Boolean)
  return [...new Set(tags)].slice(0, 6)
}

export function normalizeDishFields(
  raw: DishFields,
  partial: boolean,
): ServiceResult<Normalized> {
  const out: Normalized = {}
  if (raw.name !== undefined || !partial) {
    const name = String(raw.name ?? '').trim()
    if (!name) return { ok: false, code: 'dishNameRequired' }
    if (name.length > 30) return { ok: false, code: 'dishNameTooLong' }
    out.name = name
  }
  if (raw.description !== undefined)
    out.description = String(raw.description ?? '').trim().slice(0, 200) || null
  if (raw.instructions !== undefined) {
    const v = Array.isArray(raw.instructions)
      ? raw.instructions.map((s, i) => `${i + 1}. ${String(s).trim()}`).join('\n')
      : String(raw.instructions ?? '')
    out.instructions = v.trim().slice(0, 50_000) || null
  }
  if (raw.tags !== undefined) out.tags = parseTags(raw.tags)
  return { ok: true, value: out }
}

async function imageFromUrl(url: unknown): Promise<ServiceResult<string | null>> {
  if (url === undefined || url === null || url === '') return { ok: true, value: null }
  try {
    const res = await safeFetchResource(String(url))
    return { ok: true, value: await saveImage(res.body, 'dishes') }
  } catch {
    return { ok: false, code: 'imageFetch' }
  }
}

export async function createDishFor(user: User, raw: DishFields): Promise<ServiceResult<Dish>> {
  const n = normalizeDishFields(raw, false)
  if (!n.ok) return n
  const img = await imageFromUrl(raw.imageUrl)
  if (!img.ok) return img
  let saved: { row: Dish; coverPending: boolean }
  try {
    saved = db.transaction((tx) => {
      const row = tx
        .insert(dishes)
        .values({
          name: n.value.name!,
          description: n.value.description ?? null,
          instructions: n.value.instructions ?? null,
          tags: n.value.tags ?? [],
          imagePath: img.value,
          createdBy: user.id,
        })
        .returning()
        .get()
      const coverPending = syncCoverJob(tx, row.id, needsCover(img.value), nowSec())
      return { row, coverPending }
    }, { behavior: 'immediate' })
  } catch {
    await deleteImage(img.value)
    return { ok: false, code: 'saveFailed' }
  }
  if (saved.coverPending) wakeCoverWorker()
  return { ok: true, value: saved.row }
}

function canEdit(user: User, dish: Dish): boolean {
  return user.isAdmin || dish.createdBy === user.id
}

export async function updateDishFor(
  user: User,
  id: string,
  raw: DishFields & { status?: unknown },
): Promise<ServiceResult<Dish>> {
  const dish = db.select().from(dishes).where(eq(dishes.id, id)).get()
  if (!dish) return { ok: false, code: 'dishNotFound' }
  const n = normalizeDishFields(raw, true)
  if (!n.ok) return n
  const patch: Partial<Dish> = { ...n.value }
  if (patch.instructions !== undefined && patch.instructions !== dish.instructions) {
    patch.recipeCard = null
  }
  // 上架 / 下架和网页端一样人人可改；改内容需是创建者或管理员
  if (raw.status !== undefined) {
    if (raw.status !== 'active' && raw.status !== 'archived')
      return { ok: false, code: 'statusInvalid' }
    patch.status = raw.status
  }
  // 「GET 回来改几个字段再整个 PATCH 回去」时，imageUrl 会是原样的相对地址：视为不变
  const changesImage =
    raw.imageUrl !== undefined && !isCurrentImage(raw.imageUrl, dish.imagePath)
  const changesContent = (Object.keys(n.value) as (keyof typeof n.value)[]).some(
    (k) => JSON.stringify(n.value[k] ?? null) !== JSON.stringify(dish[k] ?? null),
  )
  if ((changesContent || changesImage) && !canEdit(user, dish))
    return { ok: false, code: 'onlyOwnerDishEdit' }

  const img = changesImage ? await imageFromUrl(raw.imageUrl) : null
  if (img && !img.ok) return img
  if (img) patch.imagePath = img.value
  // 没有任何可改的字段（如 {} 或只有未知字段）：原样返回
  if (Object.keys(patch).length === 0) return { ok: true, value: dish }

  const syncCover = changesImage || changesContent
  let saved: { row: Dish; previousImagePath: string | null }
  try {
    saved = db.transaction(
      (tx) => {
        // 下载期间可能已生成封面，以提交时的路径为准清理旧文件。
        const previousImagePath = img
          ? tx
              .select({ imagePath: dishes.imagePath })
              .from(dishes)
              .where(eq(dishes.id, id))
              .get()?.imagePath ?? null
          : null
        const row = tx
          .update(dishes)
          .set(patch)
          .where(eq(dishes.id, id))
          .returning()
          .get()
        if (!row) throw new Error('DISH_NOT_FOUND')
        if (syncCover) syncCoverJob(tx, id, needsCover(row.imagePath), nowSec())
        return { row, previousImagePath }
      },
      { behavior: 'immediate' },
    )
  } catch {
    if (img?.value) await deleteImage(img.value)
    return { ok: false, code: 'saveFailed' }
  }
  const { row, previousImagePath } = saved
  if (syncCover) wakeCoverWorker()
  if (previousImagePath && previousImagePath !== row.imagePath)
    await deleteImage(previousImagePath)
  return { ok: true, value: row }
}

function isCurrentImage(url: unknown, imagePath: string | null): boolean {
  if (url === null || url === '') return imagePath === null
  return typeof url === 'string' && imagePath !== null && url === `/api/uploads/${imagePath}`
}

/** 删除：点过的菜只下架（保留历史），没点过的真删 */
export async function deleteDishFor(
  user: User,
  id: string,
): Promise<ServiceResult<{ archived: boolean }>> {
  const result = db.transaction(
    (tx): ServiceResult<Dish | null> => {
      const dish = tx.select().from(dishes).where(eq(dishes.id, id)).get()
      if (!dish) return { ok: false, code: 'dishNotFound' }
      if (!canEdit(user, dish)) return { ok: false, code: 'onlyOwnerDishDel' }

      // 写锁覆盖订单检查与删除，防止并发点菜被级联删除。
      const used = tx
        .select({ id: orders.id })
        .from(orders)
        .where(eq(orders.dishId, id))
        .get()
      if (used) {
        tx.update(dishes)
          .set({ status: 'archived' })
          .where(eq(dishes.id, id))
          .run()
        return { ok: true, value: null }
      }
      tx.delete(dishes).where(eq(dishes.id, id)).run()
      return { ok: true, value: dish }
    },
    { behavior: 'immediate' },
  )
  if (!result.ok) return result
  if (!result.value) return { ok: true, value: { archived: true } }
  if (!result.value.imagePath) wakeCoverWorker()
  await deleteImage(result.value.imagePath)
  return { ok: true, value: { archived: false } }
}
