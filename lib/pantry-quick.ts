import {
  canonicalIngredient,
  pantryMeasure,
  roundQuantity,
} from './shopping-rules'
import {
  normalizePantryInput,
  type PantryInput,
  type PantryLocation,
} from './pantry'
import { dayjs } from './time'

export function inferPantryLocation(name: string): PantryLocation {
  // 先排除容易与「牛/米/油/冰」字样碰撞的常见冷藏或常温食材。
  if (/牛奶|酸奶|牛油果|玉米|奶油|黄油|冰菜/.test(name)) return 'fridge'
  if (/冰糖/.test(name)) return 'pantry'
  if (
    /肉|排骨|牛腩|牛排|牛腱|肥牛|羊肉|羊排|鸡翅|鸡腿|虾|鱼|蟹|丸|饺|汤圆|速冻|冰淇淋|冰激凌|雪糕|冰块|\b(beef|pork|chicken|meat|fish|shrimp|frozen)\b/i.test(
      name,
    )
  )
    return 'freezer'
  if (
    /香草精|泡打粉|小苏打|酵母|吉利丁|可可粉|抹茶粉|五香粉|十三香|孜然|辣椒粉|花椒粉|咖喱|蜂蜜|糖浆|大米|米$|面$|米粉|面粉|面条|挂面|油$|盐|糖|醋|酱|料酒|蚝油|淀粉|干货|香菇|木耳|燕麦|罐头|香料|胡椒|花椒|八角|桂皮|\b(rice|flour|salt|oil|sugar|pasta|oats)\b/i.test(
      name,
    )
  )
    return 'pantry'
  return 'fridge'
}

export function compatibleStock(current: PantryInput, incoming: PantryInput) {
  const name = canonicalIngredient(current.name)
  return (
    pantryMeasure(name, current.unit)[0] ===
      pantryMeasure(name, incoming.unit)[0] ||
    (current.quantity === null && !current.unit) ||
    (incoming.quantity === null && !incoming.unit)
  )
}

export function mergePantryInput(
  current: PantryInput,
  incoming: PantryInput,
): PantryInput {
  if (current.quantity === 0)
    return { ...incoming, note: incoming.note ?? current.note }
  const result = { ...current }
  if (incoming.expiresOn && incoming.expiresOn > (current.expiresOn ?? ''))
    result.expiresOn = incoming.expiresOn
  if (incoming.quantity === null) return result
  if (current.quantity === null)
    return { ...result, quantity: incoming.quantity, unit: incoming.unit }

  const name = canonicalIngredient(current.name)
  const [base, divisor] = pantryMeasure(name, current.unit)
  const [other, factor] = pantryMeasure(name, incoming.unit)
  if (base !== other) throw new Error('INCOMPATIBLE_UNITS')
  result.quantity = Math.min(
    99999,
    roundQuantity(current.quantity + (incoming.quantity * factor) / divisor),
  )
  return result
}

const digits = '零一二三四五六七八九'
function amount(value: string): number {
  if (value === '半') return 0.5
  if (value === '两') return 2
  if (value.includes('十')) {
    const [tens, ones] = value.split('十')
    return (tens ? digits.indexOf(tens) : 1) * 10 + digits.indexOf(ones)
  }
  return digits.includes(value) ? digits.indexOf(value) : Number(value)
}

const number = String.raw`(?:\d*\.\d+|\d+|半|两|[一二三四五六七八九]?十[一二三四五六七八九]?|[一二三四五六七八九])`
const unit = String.raw`(?:个|枚|棵|两|斤|公斤|千克|克|毫升|升|盒|袋|瓶|把|根|块|条|颗|片|包|头|瓣|罐|支|只|张|碗|(?:kg|g|ml|lb|l|pcs|boxes|box|bags?|bottles?|bunches|bunch)(?![a-z]))`
// 优先匹配日期和带单位的数量，避免把「五花肉」和「八角」的首字识别为数量。
const attributes = new RegExp(
  [
    String.raw`(?<date>\d{4}-\d{2}-\d{2})`,
    String.raw`(?<duration>${number})\s*(?<period>天|周|个月|[dw](?![a-z]))`,
    String.raw`(?<location>冷冻|冷藏|常温|干货|储藏|(?<!速)冻(?!豆腐)|\b(?:fridge|freezer|pantry)\b)`,
    String.raw`(?<quantity>-?${number})\s*(?<unit>${unit})`,
    String.raw`(?<count>-?(?:\d*\.\d+|\d+))`,
  ].join('|'),
  'gi',
)

export function parseQuickPantryInput(
  raw: string,
  today: string,
): PantryInput[] {
  const items: PantryInput[] = []
  let count = 0
  for (const line of raw.split(/[,，、;；\r\n]+/)) {
    if (count >= 30) break
    let name = ''
    let quantity: number | null = null
    let unit: string | null = null
    let location: PantryLocation | undefined
    let expiresOn: string | null = null
    function finish() {
      if (!name || count >= 30) return
      const parsed = normalizePantryInput({
        name,
        quantity,
        unit,
        location: location ?? inferPantryLocation(name),
        expiresOn,
      })
      if (parsed.ok && /\p{L}/u.test(name)) {
        const key = canonicalIngredient(name)
        const index = items.findIndex(
          (item) =>
            canonicalIngredient(item.name) === key &&
            compatibleStock(item, parsed.value),
        )
        if (index < 0) items.push(parsed.value)
        else items[index] = mergePantryInput(items[index], parsed.value)
        count++
      }
      name = ''
      quantity = null
      unit = null
      expiresOn = null
      location = undefined
    }

    // 数量可在食材前后。遇到下一个名称时才结算上一项，保留中间的分区和日期。
    function readNames(text: string) {
      for (const part of text
        .trim()
        .split(/(?<=\p{Script=Han})\s+|\s+(?=\p{Script=Han})/u)) {
        if (!part || count >= 30) continue
        finish()
        name = part
      }
    }
    let offset = 0
    for (const match of line.matchAll(attributes)) {
      if (count >= 30) break
      readNames(line.slice(offset, match.index))
      offset = match.index + match[0].length
      const attr = match.groups!
      if (attr.date) expiresOn = attr.date
      else if (attr.duration) {
        const period = attr.period.toLowerCase()
        const n = amount(attr.duration)
        const start = dayjs(today, 'YYYY-MM-DD')
        const days = period === '个月' ? 30 : /周|w/.test(period) ? 7 : 1
        const expiry =
          period === '个月' && Number.isInteger(n)
            ? start.add(n, 'month')
            : start.add(Math.round(n * days), 'day')
        expiresOn = expiry.format('YYYY-MM-DD')
      } else if (attr.location) {
        location = /冻|freezer/i.test(attr.location)
          ? 'freezer'
          : /冷藏|fridge/i.test(attr.location)
            ? 'fridge'
            : 'pantry'
      } else {
        if (quantity !== null) finish()
        quantity = amount(attr.quantity ?? attr.count)
        unit =
          attr.unit
            ?.toLowerCase()
            .replace(/^(box|bunch)es$/, '$1')
            .replace(/^(bag|bottle)s$/, '$1') ?? null
      }
    }
    if (count >= 30) break
    readNames(line.slice(offset))
    finish()
  }
  return items
}
