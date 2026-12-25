import { clovesPerHead, isStaple } from './shopping-rules'
import type { PantryItem } from './db/schema'

type Stock = Pick<PantryItem, 'name' | 'unit' | 'quantity' | 'expiresOn'>
type Order = {
  dishId: string
  dishName: string
  dishInstructions: string | null
  dishRecipeCard?: import('./recipe/card').RecipeCard | null
  quantity: number
}
type Ingredient = {
  roundUp?: boolean
  name: string
  amount: number | null
  unit: string
}

const aliases = new Map(
  Object.entries({
    番茄: '西红柿',
    西红柿: '西红柿',
    土豆: '土豆',
    马铃薯: '土豆',
    食盐: '盐',
    食用盐: '盐',
    蒜: '大蒜',
    蒜头: '大蒜',
    蒜瓣: '大蒜',
    姜: '生姜',
    猪五花肉: '五花肉',
  }),
)
function canonical(name: string) {
  const key = name.trim().toLowerCase()
  return aliases.get(key) ?? key
}

function measure(n: number, unit: string): [number, string] {
  switch (unit.trim().toLowerCase()) {
    case '公斤':
    case 'kg':
    case '千克':
      return [n * 1000, '克']
    case '斤':
      return [n * 500, '克']
    case 'g':
      return [n, '克']
    case 'l':
    case '升':
      return [n * 1000, '毫升']
    case 'ml':
      return [n, '毫升']
    default:
      return [n, unit.trim().toLowerCase()]
  }
}

const quantity =
  /^([^\d~～+\-/]{1,24}?)\s*[=:：]?\s*(?:大约|约)?\s*(\d+(?:\.\d+)?)\s*(千克|公斤|毫升|kg|ml|g|l|克|斤|升|个|条|颗|粒|片|盒|瓶|块|包|袋|只|根|支|把|头|瓣|枚|勺|张|杯|罐|棵|碗)\s*(?:[×*x]\s*份数)?[，。]?(?:向上取整)?$/i
const tools =
  /盘|盆|碗|机$|勺子|吧勺|纸$|杯|计时器|定时器|打蛋器|压汁器|过滤袋|锅$|锅铲|锅盖|蒸锅用水|电蒸炉|刷子|碟子?$|蒸架|蒸笼|笊篱|微波炉|冰箱|烤箱|空气炸|烤盘|烤架|量杯|秤|工具|刀|砧板|案板|筷|漏勺|保鲜膜|厨房纸|锡纸|烘焙纸|搅拌机|料理机|破壁机|电饭煲|容器|模具|滤网|^.{0,2}(碗|盘|盆|铲子|勺子|清水|水)$/

// 只转换完整的中文用量，避免把“十二个”拆成“十”和“2 个”。
function normalizeAmount(value: string): string {
  if (value === '半') return '0.5'
  const digits = value.replace(/两/g, '二')
  const digit = (char: string) => '零一二三四五六七八九'.indexOf(char)
  if (/^[一二三四五六七八九]$/.test(digits)) return String(digit(digits))
  const tens = digits.match(
    /^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/,
  )
  if (!tens) return value
  return String(
    (tens[1] ? digit(tens[1]) : 1) * 10 + (tens[2] ? digit(tens[2]) : 0),
  )
}

function parseItem(raw: string): Ingredient | null {
  if (raw.length > 100) return null
  const text = raw
    .trim()
    .replace(/[（(][^）)]*[）)]/g, '')
    .trim()
    .replace(
      /[零一二两三四五六七八九十百千万半]+(?=\s*(?:千克|公斤|毫升|克|斤|升|个|条|颗|粒|片|盒|瓶|块|包|袋|只|根|支|把|头|瓣|枚|勺|张|杯|罐|棵|碗)$)/,
      normalizeAmount,
    )
    .replace(
      /^(\d+(?:\.\d+)?\s*(?:千克|公斤|毫升|kg|ml|g|l|克|斤|升|个|头|条|片|根|袋|盒|块))\s*(.+)$/i,
      '$2 $1',
    )
  const match = text.match(quantity)
  const name = (match?.[1] ?? text.split(/[=:：\d~～]/)[0])
    .replace(/(?:\s*适量|少许|若干|约|半个|[,，。；;\s])+$/g, '')
    .trim()
  if (
    !name ||
    /^[一二两三四五六七八九十]$/.test(name) ||
    name.length > 12 ||
    /[（）()]/.test(name) ||
    tools.test(name) ||
    /[，。:：；?!！？\/=*]|^注|建议|需要|准备|如果|可以|使用|推荐|最好|用量|其余|例如|一个人|保质期|即可|火候|可能|可额外|可根据|原料|^调料$|配料|食材/.test(
      name,
    )
  )
    return null
  const [amount, unit] = match
    ? ([Number(match[2]), match[3]] as const)
    : ([null, ''] as const)
  return { name: canonical(name), amount, unit }
}

// Only parse ingredient sections, never numbers from cooking steps.
export function ingredients(text: string) {
  const items = new Map<string, Ingredient>()
  let section: 'ingredients' | 'amounts' | null = null
  for (const line of text.split(/\r?\n/)) {
    const plain = line
      .trim()
      .replace(/^#+\s*|[`]/g, '')
      .replace(/\*\*/g, '')
    if (plain.startsWith('>')) continue
    const header = plain.match(
      /^(必备原料(?:和工具)?|必须材料|原料|用料|配料|食材|材料|主料|辅料|ingredients)\s*[:：]?\s*(.*)$/i,
    )
    if (
      /^(操作|做法|步骤|制作步骤|烹饪步骤|附加内容|directions|instructions)/i.test(
        plain,
      )
    )
      break
    if (/^计算[:：]?$/.test(plain)) {
      section = 'amounts'
      continue
    }
    if (/^(可选|工具|设备)/.test(plain)) {
      section = null
      continue
    }
    if (header) section = 'ingredients'
    if (!section || !plain || plain.length > 1000) continue
    const value = (header ? header[2] : plain)
      .replace(/^[-•*+]\s*/, '')
      .replace(/^(主料|辅料|调味料|调料|配料|原料)[:：]/, '')
    if (section === 'amounts' && !/^[-•*+]/.test(plain)) continue
    if (/可选|工具[:：]|^注[:：]/.test(value)) continue
    const clean = value
      .replace(/[（(][^）)]*[）)]/g, '')
      .replace(/，向上取整/g, '')
    for (const part of clean.split(/[、,，;；+]/)) {
      const item = parseItem(part)
      if (!item) continue
      const old = items.get(item.name)
      if (section === 'amounts' && (!old || item.amount === null)) continue
      if (plain.includes('向上取整') && item.amount !== null)
        item.roundUp = true
      if (!old || old.amount === null) items.set(item.name, item)
    }
  }
  return [...items.values()]
}

const round = (n: number) => Math.round(n * 100) / 100
export function shoppingList(
  orders: Order[],
  stock: Stock[],
  today: string,
  settings: ReadonlyMap<string, string> = new Map(),
) {
  const dishes = new Map(orders.map((order) => [order.dishId, order]))
  const needs = new Map<
    string,
    Ingredient & { sources: string[]; displayUnit: string }
  >()
  const missing: string[] = []
  for (const dish of dishes.values()) {
    const items: Ingredient[] =
      dish.dishRecipeCard?.ingredients ??
      ingredients(dish.dishInstructions ?? '')
    if (!items.length) missing.push(dish.dishName)
    for (const item of items) {
      const name = canonical(item.name)
      const [value, unit] = measure(item.amount ?? 0, item.unit)
      const id = JSON.stringify([name, unit])
      const group = needs.get(id) ?? {
        name,
        unit,
        displayUnit: item.unit,
        amount: 0,
        sources: [] as string[],
      }
      // 同单位保留原方写法。混合单位采用共同计量单位，避免舍入后少买。
      if (group.displayUnit !== item.unit) group.displayUnit = unit
      if (!group.sources.includes(dish.dishName))
        group.sources.push(dish.dishName)
      group.amount =
        group.amount === null || item.amount === null
          ? null
          : round(group.amount + (item.roundUp ? Math.ceil(value) : value))
      needs.set(id, group)
    }
  }
  const available = new Map<string, Stock[]>()
  const depleted = new Set<string>()
  for (const item of stock) {
    const key = canonical(item.name)
    if (item.quantity === 0 || (item.expiresOn && item.expiresOn < today)) {
      depleted.add(key)
      continue
    }
    const list = available.get(key) ?? []
    list.push(item)
    available.set(key, list)
  }
  const rows = [...needs.values()].map((item) => {
    const matches = available.get(item.name) ?? []
    let have = 0
    let uncertain = item.amount === null
    for (const match of matches) {
      const [qty, unit] = measure(match.quantity ?? 0, match.unit ?? '')
      if (unit === item.unit && match.quantity !== null) have += qty
      else if (
        item.name === '大蒜' &&
        item.unit === '瓣' &&
        unit === '头' &&
        !needs.has(JSON.stringify(['大蒜', '头']))
      ) {
        have += qty * clovesPerHead
        uncertain = true
      } else uncertain = true
    }
    const need =
      item.amount === null ? null : Math.max(0, round(item.amount - have))
    const [factor] = measure(1, item.displayUnit)
    const display = (n: number | null) =>
      n === null ? null : Number((n / factor).toFixed(6))
    return {
      ...item,
      need,
      displayAmount: display(item.amount),
      displayNeed: display(need),
      staple: isStaple(item.name, settings),
      shortage:
        (!matches.length && depleted.has(item.name)) ||
        (have > 0 && need !== null && need > 0),
      uncertain,
      stock: matches.map((m) => String(m.quantity ?? '') + (m.unit ?? '')),
      key: JSON.stringify([item.name, item.unit, item.amount, need]),
    }
  })
  return { rows, missing }
}
