import { db } from '@/lib/db/client'
import { apiDishPage } from '@/lib/api/dish-page'
import { fail, ok, readJson, withApi } from '@/lib/api/http'
import { dishOut } from '@/lib/api/serialize'
import { createDishFor } from '@/lib/services/dishes'
import { revalidatePath } from 'next/cache'

export const dynamic = 'force-dynamic'

/** 菜品列表：?q=搜索词 &tag=分类 &status=active|archived|all（默认 active） */
export const GET = withApi((req) => {
  const page = apiDishPage(db, new URL(req.url).searchParams)
  if (page.error) return fail(page.error)
  const data = page.rows.map(dishOut)
  if (!page.paged) return ok(data)
  return Response.json(
    { data, hasMore: page.nextBefore !== null, nextBefore: page.nextBefore },
    { headers: { 'Cache-Control': 'no-store' } },
  )
})

/** 新建菜品：{ name, description?, instructions?(字符串或步骤数组), tags?, imageUrl? } */
export const POST = withApi(async (req, user) => {
  const body = await readJson(req)
  if (!body) return fail('badJson')
  const res = await createDishFor(user, body)
  if (!res.ok) return fail(res.code)
  revalidatePath('/dishes')
  return ok(dishOut(res.value), 201)
})
