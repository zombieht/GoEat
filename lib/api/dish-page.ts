import { and, desc, eq, sql } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { dishes } from '@/lib/db/schema'

/** 不带分页参数时仍返回所有匹配菜品。相同创建时间按 id 稳定排序。 */
export function apiDishPage(
  db: Pick<BetterSQLite3Database, 'select'>,
  params: URLSearchParams,
) {
  const before = params.get('before')
  const paged = before !== null || params.has('limit')
  const limit = Number(params.get('limit') ?? 30)
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    return { error: 'limitInvalid' } as const

  const filters = []
  if (before !== null) {
    const cursor = /^(\d+):([\w-]{1,128})$/.exec(before)
    if (!cursor || !Number.isSafeInteger(Number(cursor[1])))
      return { error: 'beforeInvalid' } as const
    filters.push(
      sql`(${dishes.createdAt}, ${dishes.id}) < (${Number(cursor[1])}, ${cursor[2]})`,
    )
  }
  const status = params.get('status')
  if (status !== 'all')
    filters.push(
      eq(dishes.status, status === 'archived' ? 'archived' : 'active'),
    )
  const tag = params.get('tag')
  if (tag)
    filters.push(
      sql`EXISTS (SELECT 1 FROM json_each(${dishes.tags}) WHERE value = ${tag})`,
    )
  const words = params.get('q')?.toLowerCase().split(/\s+/).filter(Boolean)
  if (words?.length) {
    filters.push(sql`NOT EXISTS (
      SELECT 1 FROM json_each(${JSON.stringify(words)}) word
      WHERE instr(goeat_lower(${dishes.name} || ' ' || coalesce(${dishes.description}, '') || ' ' ||
        coalesce((SELECT group_concat(value, ' ') FROM json_each(${dishes.tags})), '')), word.value) = 0
    )`)
  }

  const query = db
    .select({
      id: dishes.id,
      name: dishes.name,
      description: dishes.description,
      tags: dishes.tags,
      status: dishes.status,
      imagePath: dishes.imagePath,
      createdAt: dishes.createdAt,
      ...(params.get('detail') === 'brief'
        ? {}
        : { instructions: dishes.instructions }),
    })
    .from(dishes)
    .where(and(...filters))
    .orderBy(desc(dishes.createdAt), desc(dishes.id))
  const rows = paged ? query.limit(limit + 1).all() : query.all()
  const more = paged && rows.length > limit
  if (more) rows.pop()
  const last = rows.at(-1)
  return {
    rows,
    paged,
    nextBefore: more && last ? last.createdAt + ':' + last.id : null,
  }
}
