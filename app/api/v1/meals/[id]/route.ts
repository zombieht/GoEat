import { revalidatePath } from 'next/cache'
import { fail, ok, readJson, withApi } from '@/lib/api/http'
import { mealDetailOut } from '@/lib/api/serialize'
import { getMealDetail } from '@/lib/meals'
import { updateMealFor } from '@/lib/services/meals'
import type { Meal } from '@/lib/db/schema'

export const dynamic = 'force-dynamic'

/** 饭局详情：含按菜聚合的「谁点了几份」和评价 */
export const GET = withApi<{ id: string }>((_req, _user, { id }) => {
  const detail = getMealDetail(id)
  return detail ? ok(mealDetailOut(detail)) : fail('mealNotFound')
})

/**
 * 更新饭局掌勺人或状态：
 * { cook?: "me" | null, status?: "ordering" | "cooking" | "done" | "cancelled" }
 */
export const PATCH = withApi<{ id: string }>(async (req, user, { id }) => {
  const body = await readJson(req)
  if (!body) return fail('badJson')
  const patch: { cook?: 'me' | null; status?: Meal['status'] } = {}
  if (Object.hasOwn(body, 'cook')) {
    if (body.cook !== 'me' && body.cook !== null)
      return fail('mealPatchInvalid')
    patch.cook = body.cook
  }
  if (Object.hasOwn(body, 'status')) {
    if (typeof body.status !== 'string') return fail('statusInvalid')
    patch.status = body.status as Meal['status']
  }
  const res = updateMealFor(user, id, patch)
  if (!res.ok) return fail(res.code)
  revalidatePath(`/meals/${id}`)
  revalidatePath('/meals')
  revalidatePath('/home')
  const detail = getMealDetail(id)
  return detail ? ok(mealDetailOut(detail)) : fail('mealNotFound')
})
