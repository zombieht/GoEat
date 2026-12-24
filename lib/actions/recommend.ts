'use server'

import { db } from '@/lib/db/client'
import { dishes } from '@/lib/db/schema'
import { readPage } from '@/lib/catalog-page'
import { eq } from 'drizzle-orm'
import { getCurrentUser, requireUser } from '@/lib/auth/user'
import { getMeal } from '@/lib/meals'
import { getLocale, getT } from '@/lib/i18n/server'
import { smartRecommend, type SmartResult } from '@/lib/recommend/service'

/** 点菜页「智能」配一桌 */
export async function smartPick(
  mealId: string,
  plan: Record<string, number>,
  excludeIds: string[],
): Promise<
  | ({ ok: true; rows: ReturnType<typeof selected> } & SmartResult)
  | { ok: false; error: string }
> {
  const t = await getT()
  const me = await getCurrentUser()
  if (!me) return { ok: false, error: t('err.loginRequired') }
  const meal = getMeal(mealId)
  if (!meal) return { ok: false, error: t('err.mealNotFound') }
  const safePlan: Record<string, number> = {}
  for (const [k, v] of Object.entries(plan ?? {}).slice(0, 20))
    safePlan[String(k).slice(0, 40)] = Number(v) || 0
  const res = await smartRecommend({
    meal,
    plan: safePlan,
    excludeIds: Array.isArray(excludeIds)
      ? excludeIds.slice(0, 500).map(String)
      : [],
    locale: await getLocale(),
  })
  return { ok: true, ...res, rows: selected(res.picks.map((p) => p.id)) }
}

function selected(ids: string[]) {
  return readPage(db.$client, { ids, ranked: true }, 0, ids.length).items
}
/** 加权不放回抽样：最近吃过的菜权重降到 1/4，换换口味 */
function weightedSample<T extends { id: string }>(
  pool: T[],
  n: number,
  weight: (x: T) => number,
): T[] {
  const left = [...pool]
  const out: T[] = []
  while (out.length < n && left.length > 0) {
    const total = left.reduce((s, x) => s + weight(x), 0)
    let r = Math.random() * total
    let i = 0
    for (; i < left.length - 1; i++) {
      r -= weight(left[i])
      if (r <= 0) break
    }
    out.push(left.splice(i, 1)[0])
  }
  return out
}

export async function randomDishes(
  plan: Record<string, number>,
  picked: string[],
  recentIds: string[],
) {
  await requireUser()
  const recent = new Set(recentIds)
  const pickedIds = new Set(picked)
  const poolRows = db
    .select({ id: dishes.id, tags: dishes.tags })
    .from(dishes)
    .where(eq(dishes.status, 'active'))
    .all()
  type RDish = (typeof poolRows)[number]
  const p = Object.fromEntries(
    Object.entries(plan)
      .slice(0, 20)
      .map(([key, n]) => [
        key,
        Math.min(6, Math.max(0, Math.floor(Number(n)))),
      ]),
  )
  const ANY = '__any__'
  const chosen = new Set<string>()
  const out: RDish[] = []
  const weight = (d: RDish) => (recent.has(d.id) ? 0.25 : 1)
  const entries = Object.entries(p).filter(([, n]) => n > 0)
  // 先抽具体分类，最后抽「不限」
  entries.sort(([a], [b]) => (a === ANY ? 1 : 0) - (b === ANY ? 1 : 0))
  for (const [tag, n] of entries) {
    const pool = poolRows.filter(
      (d) =>
        !chosen.has(d.id) &&
        !pickedIds.has(d.id) &&
        (tag === ANY || (d.tags ?? []).includes(tag)),
    )
    for (const d of weightedSample(pool, n, weight)) {
      chosen.add(d.id)
      out.push(d)
    }
  }
  return selected(out.map((d) => d.id))
}
