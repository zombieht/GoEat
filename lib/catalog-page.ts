import type Database from 'better-sqlite3'
import type { DishPreview } from './dish-list'
import { dishSearchWords } from './dish-search'
import { sortTagCounts } from './dish-categories'

export type Filters = {
  query?: string
  tag?: string
  ids?: string[]
  ranked?: boolean
  archived?: boolean
}
export type DishPage = { items: DishPreview[]; total: number }
export type Catalog = {
  first: DishPage
  version: string
  archived: number
  tags: { tag: string; count: number }[]
  mode: 'list' | 'grid'
}
type RawDish = Omit<DishPreview, 'tags' | 'hasInstructions'> & {
  tags: string | null
  hasInstructions: number
}

export function readPage(
  sqlite: Database.Database,
  filter: Filters,
  offset = 0,
  limit = 30,
): DishPage {
  const params: Record<string, string> = {
    status: filter.archived ? 'archived' : 'active',
  }
  const clauses = ['d.status=@status']
  if (filter.tag) {
    params.tag = filter.tag
    clauses.push('EXISTS (SELECT 1 FROM json_each(d.tags) WHERE value=@tag)')
  }
  const words = dishSearchWords(filter.query ?? '')
  if (words.length) {
    params.words = JSON.stringify(words)
    clauses.push(`NOT EXISTS (SELECT 1 FROM json_each(@words) AS word
      WHERE instr(goeat_search_text(d.name || ' ' || coalesce(d.description,'') || ' ' ||
        coalesce((SELECT group_concat(value,' ') FROM json_each(d.tags)),'')), word.value)=0
      AND instr(goeat_search_text(CASE WHEN d.recipe_card IS NOT NULL THEN
        coalesce((SELECT group_concat(json_extract(value,'$.name'),' ')
          FROM json_each(d.recipe_card,'$.ingredients')), '')
        ELSE goeat_ingredients(coalesce(d.instructions,'')) END), word.value)=0)`)
  }
  let join = ''
  let sort = 'd.created_at DESC,d.id DESC'
  if (filter.ids) {
    if (!filter.ids.length) return { total: 0, items: [] }
    params.ids = JSON.stringify([...new Set(filter.ids)])
    join = 'JOIN json_each(@ids) requested ON d.id=requested.value'
    if (filter.ranked) sort = 'requested.key'
  }
  const source = 'FROM dishes d ' + join
  const where = ' WHERE ' + clauses.join(' AND ')
  const total = sqlite
    .prepare('SELECT count(*) ' + source + where)
    .pluck()
    .get(params) as number
  const page = sqlite
    .prepare(
      `SELECT d.id,d.name,d.description,d.tags,d.image_path AS imagePath,
   j.started_at AS coverStartedAt,
   CASE
       WHEN j.dish_id IS NULL THEN NULL
       WHEN j.status='running' AND j.attempts > 1 THEN 'regenerating'
       WHEN j.status IN ('running', 'failed') THEN j.status
       WHEN NOT EXISTS (SELECT 1 FROM settings WHERE key='llm.image.enabled' AND value='1') THEN 'paused'
       WHEN j.attempts > 0 THEN 'retrying'
       ELSE 'queued'
   END AS coverStatus,
   coalesce(d.instructions,'') <> '' AS hasInstructions
   ${source} LEFT JOIN dish_cover_jobs j ON j.dish_id=d.id AND d.image_path IS NULL
   ${where}
   ORDER BY ${sort} LIMIT @limit OFFSET @offset`,
    )
    .all({ ...params, limit, offset }) as RawDish[]
  const items = page.map((d) => ({
    ...d,
    tags: d.tags ? JSON.parse(d.tags) : null,
    hasInstructions: Boolean(d.hasInstructions),
  }))
  return { total, items }
}

export function readCatalog(
  sqlite: Database.Database,
  version: string,
): Catalog {
  const first = readPage(sqlite, {}, 0, 12)
  const stats = sqlite
    .prepare(
      `SELECT t.value AS tag,count(*) AS count
   FROM dishes d,json_each(d.tags) t WHERE d.status='active' GROUP BY t.value`,
    )
    .all() as { tag: string; count: number }[]
  const archived = sqlite
    .prepare("SELECT count(*) FROM dishes WHERE status='archived'")
    .pluck()
    .get() as number
  const images = sqlite
    .prepare(
      "SELECT count(*) FROM dishes WHERE status='active' AND image_path IS NOT NULL",
    )
    .pluck()
    .get() as number
  return {
    first,
    version,
    archived,
    tags: sortTagCounts(stats),
    mode: images * 2 >= first.total ? 'grid' : 'list',
  }
}
