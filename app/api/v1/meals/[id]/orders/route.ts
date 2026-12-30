import { revalidatePath } from 'next/cache'
import { fail, ok, readJson, withApi } from '@/lib/api/http'
import { addOrdersFor, setOrderQuantityFor } from '@/lib/services/meals'

export const dynamic = 'force-dynamic'

/**
 * 以令牌所属成员的身份点菜：
 * - { dishId, quantity?, note? }：默认 1 点菜，0 取消
 * - { dishIds: [...], note? }：一次点上多道，备注应用于每道菜
 */
export const POST = withApi<{ id: string }>(async (req, user, { id }) => {
  const body = await readJson(req)
  if (!body) return fail('badJson')
  const { dishId, dishIds, note, quantity = 1 } = body
  if (note !== undefined && typeof note !== 'string') return fail('noteInvalid')
  const batch = Array.isArray(dishIds)
  if (!batch && !dishId) return fail('badJson')
  const res = batch
    ? addOrdersFor(user, id, dishIds.map(String), note)
    : quantity === 1 && note !== undefined
      ? addOrdersFor(user, id, String(dishId), note)
      : setOrderQuantityFor(user, id, String(dishId), quantity)
  if (!res.ok) return fail(res.code)
  revalidatePath(`/meals/${id}`)
  revalidatePath('/meals')
  revalidatePath('/home')
  return ok(batch ? res.value : { quantity })
})
