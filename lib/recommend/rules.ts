/**
 * 「智能推荐」的规则引擎（不依赖 LLM，也是 LLM 失败时的兜底）。纯函数。
 *
 * 打分思路：
 * - 用得上家里库存（快过期的更优先）
 * - 应季食材、契合冷热的做法
 * - 最近几天吃过的降权
 * - 加一点随机，避免每次都一样
 */
import { seasonalHit, weatherHit } from './season'

export const ANY_TAG = '__any__'

export type RecDish = {
  id: string
  name: string
  description?: string | null
  instructions?: string | null
  tags: string[] | null
}

export type RecPantryItem = {
  name: string
  quantity?: number | null
  unit?: string | null
  expiresOn?: string | null
}

export type Slot = { tag: string; count: number }

export type Reason =
  | { kind: 'expiring'; item: string }
  | { kind: 'pantry'; item: string }
  | { kind: 'seasonal'; item: string }
  | { kind: 'weather'; feel: 'hot' | 'cold' }
  | { kind: 'fresh' }

export type RulePick = { id: string; reasons: Reason[] }

/** 同一种食材的常见叫法 */
const SYNONYMS: string[][] = [
  ['番茄', '西红柿'],
  ['土豆', '马铃薯', '洋芋'],
  ['包菜', '圆白菜', '卷心菜', '甘蓝'],
  ['香菜', '芫荽'],
  ['红薯', '地瓜', '番薯'],
  ['玉米', '苞谷'],
  ['牛奶', '纯牛奶', '鲜牛奶', '全脂牛奶'],
  ['五花肉', '猪五花肉'],
  ['小米辣', '小米椒'],
  ['鸡蛋', '全蛋', '蛋黄', '蛋清', '蛋白', '蛋'],
  ['大蒜', '蒜', '蒜头', '蒜瓣'],
  ['生姜', '姜', '老姜'],
]

function aliases(name: string): string[] {
  const n = name.trim().toLowerCase()
  if (!n) return []
  const group = SYNONYMS.find((g) => g.includes(n))
  // 「蛋」太宽泛：库存写「蛋」时只匹配菜名里的「蛋」
  return group && n !== '蛋' ? group : [n]
}

/**
 * 调味料、葱姜蒜这类几乎每道菜做法里都会出现，按做法全文匹配会让「家里有盐」刷屏、
 * 把所有菜的分数一起抬高。它们（以及单字名称）只在菜名里出现时才算用得上。
 */
const STAPLES = new Set([
  '盐',
  '盐巴',
  '精盐',
  '海盐',
  '食盐',
  '糖',
  '油',
  '醋',
  '香醋',
  '陈醋',
  '白醋',
  '米醋',
  '黑醋',
  '水',
  '葱',
  '姜',
  '蒜',
  '酒',
  '面粉',
  '淀粉',
  '生粉',
  '玉米淀粉',
  '土豆淀粉',
  '白糖',
  '白砂糖',
  '细砂糖',
  '绵白糖',
  '黄冰糖',
  '黑糖',
  '冰糖',
  '红糖',
  '酱油',
  '蒸鱼豉油',
  '生抽',
  '老抽',
  '料酒',
  '蚝油',
  '香油',
  '芝麻油',
  '食用油',
  '玉米油',
  '色拉油',
  '花生油',
  '菜籽油',
  '橄榄油',
  '味精',
  '鸡精',
  '鸡粉',
  '胡椒',
  '胡椒粉',
  '白胡椒粉',
  '黑胡椒粉',
  '五香粉',
  '孜然粉',
  '花椒粉',
  '花椒',
  '八角',
  '桂皮',
  '香叶',
  '辣椒面',
  '豆瓣酱',
  '大葱',
  '小葱',
  '香葱',
  '生姜',
  '老姜',
  '大蒜',
  '蒜头',
  '蒜瓣',
  'salt',
  'sugar',
  'oil',
  'vinegar',
  'soy sauce',
  'pepper',
  'garlic',
  'ginger',
  'scallion',
  'water',
])

function nameOnly(alias: string): boolean {
  return [...alias].length <= 1 || STAPLES.has(alias)
}

export function dishText(d: RecDish): string {
  return [d.name, d.description ?? '', (d.instructions ?? '').slice(0, 3000)]
    .join('\n')
    .toLowerCase()
}

/** 两个 YYYY-MM-DD 相差天数（b - a） */
export function daysBetween(a: string, b: string): number {
  const ms = (s: string) => {
    const [y, m, d] = s.split('-').map(Number)
    return Date.UTC(y, m - 1, d)
  }
  return Math.round((ms(b) - ms(a)) / 86_400_000)
}

/** 每轮推荐只计算一次库存有效期、别名和匹配范围。 */
export function preparePantry(pantry: RecPantryItem[], today: string) {
  const available = pantry.flatMap((item) => {
    if (item.quantity === 0) return []
    const daysLeft = item.expiresOn ? daysBetween(today, item.expiresOn) : null
    if (daysLeft !== null && daysLeft < 0) return []
    const terms = aliases(item.name).map((term) => ({
      term,
      narrow: nameOnly(term),
    }))
    return [{ hit: { item, daysLeft }, terms }]
  })
  return (dish: RecDish, text = dishText(dish)) => {
    const name = dish.name.toLowerCase()
    const hits = []
    for (const { hit, terms } of available) {
      for (const { term, narrow } of terms) {
        if ((narrow ? name : text).includes(term)) {
          hits.push(hit)
          break
        }
      }
    }
    return hits
  }
}

export function pantryMatches(
  dish: RecDish,
  pantry: RecPantryItem[],
  today: string,
  text = dishText(dish),
) {
  return preparePantry(pantry, today)(dish, text)
}

/** 计划 → 有序的槽位（具体分类在前，「不限」最后） */
export function planToSlots(plan: Record<string, number>): Slot[] {
  return Object.entries(plan)
    .map(([tag, count]) => ({
      tag,
      count: Math.max(0, Math.min(6, Math.floor(Number(count) || 0))),
    }))
    .filter((s) => s.count > 0)
    .sort((a, b) => (a.tag === ANY_TAG ? 1 : 0) - (b.tag === ANY_TAG ? 1 : 0))
}

export function slotPool(
  dishes: RecDish[],
  slot: Slot,
  taken: Set<string>,
): RecDish[] {
  return dishes.filter(
    (d) =>
      !taken.has(d.id) &&
      (slot.tag === ANY_TAG || (d.tags ?? []).includes(slot.tag)),
  )
}

export function scoreDish(
  dish: RecDish,
  ctx: { pantry: RecPantryItem[]; recent: Set<string>; date: string },
  match = preparePantry(ctx.pantry, ctx.date),
): { score: number; reasons: Reason[] } {
  const text = dishText(dish)
  const reasons: Reason[] = []
  let score = 1

  const hits = match(dish, text)
  const expiring = hits
    .filter((h) => h.daysLeft !== null && h.daysLeft <= 3)
    .sort((a, b) => a.daysLeft! - b.daysLeft!)
  if (expiring.length > 0) {
    score += 3
    reasons.push({ kind: 'expiring', item: expiring[0].item.name })
  } else if (hits.length > 0) {
    score += 2
    reasons.push({ kind: 'pantry', item: hits[0].item.name })
  }

  const seasonal = seasonalHit(text, ctx.date)
  if (seasonal) {
    score += 1.2
    reasons.push({ kind: 'seasonal', item: seasonal })
  }
  const feel = weatherHit(text, ctx.date)
  if (feel) {
    score += 0.6
    reasons.push({ kind: 'weather', feel })
  }

  if (ctx.recent.has(dish.id)) score -= 1.5
  else if (reasons.length === 0) reasons.push({ kind: 'fresh' })

  return { score, reasons }
}

/** 按槽位挑菜：每个槽位里取「分数 + 随机扰动」最高的 n 道 */
export function rulePick(input: {
  dishes: RecDish[]
  slots: Slot[]
  pantry: RecPantryItem[]
  recentIds: Iterable<string>
  excludeIds: Iterable<string>
  date: string
  random?: () => number
}): RulePick[] {
  const random = input.random ?? Math.random
  const recent = new Set(input.recentIds)
  const taken = new Set(input.excludeIds)
  const ctx = { pantry: input.pantry, recent, date: input.date }
  const match = preparePantry(input.pantry, input.date)
  const scores = new Map<RecDish, ReturnType<typeof scoreDish>>()
  const out: RulePick[] = []
  for (const slot of input.slots) {
    const ranked = slotPool(input.dishes, slot, taken)
      .map((d) => {
        const s = scores.get(d) ?? scoreDish(d, ctx, match)
        scores.set(d, s)
        return { d, reasons: s.reasons, rank: s.score + random() * 1.2 }
      })
      .sort((a, b) => b.rank - a.rank)
      .slice(0, slot.count)
    for (const r of ranked) {
      taken.add(r.d.id)
      out.push({ id: r.d.id, reasons: r.reasons })
    }
  }
  return out
}
