import { revalidatePath } from 'next/cache'
import { fail, ok, readJson, withApi } from '@/lib/api/http'
import {
  applyShoppingChange,
  getMealShopping,
  shoppingOut,
} from '@/lib/services/shopping'

export const dynamic = 'force-dynamic'

/** 读取指定饭局的采购清单（含分组、已购状态与库存扣减结果） */
export const GET = withApi<{ id: string }>((_req, _user, { id }) => {
  const res = getMealShopping(id)
  return res.ok ? ok(shoppingOut(res.value)) : fail(res.code)
})

/**
 * 更新采购清单：
 * - { action: "add", label: "牛奶 2 盒" }
 * - { action: "open" | "checked" | "hidden" | "auto", key: "..." }
 * - { action: "staple", name: "盐", enabled: true }
 */
export const PATCH = withApi<{ id: string }>(async (req, _user, { id }) => {
  const body = await readJson(req)
  if (!body) return fail('badJson')
  const updated = applyShoppingChange(id, body)
  if (!updated.ok) return fail(updated.code)
  revalidatePath('/meals/' + encodeURIComponent(id) + '/shopping')
  const fresh = getMealShopping(id)
  return fresh.ok ? ok(shoppingOut(fresh.value)) : fail(fresh.code)
})
