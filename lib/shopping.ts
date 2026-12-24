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
  /^([^\d~～+\-/]{1,24}?)\s*[=:：]?\s*(?:大约|约)?\s*(\d+(?:\.\d+)?)\s*(千克|公斤|毫升|kg|ml|g|l|克|斤|升|个|条|颗|粒|片|盒|瓶|块|包|袋|只|根|支|把|瓣|枚|勺|张|杯|罐|棵|碗)\s*(?:[×*x]\s*份数)?[，。]?(?:向上取整)?$/i
const tools =
  /盘|盆|碗|机$|勺子|吧勺|纸$|杯|计时器|定时器|打蛋器|压汁器|过滤袋|锅|微波炉|冰箱|烤箱|空气炸|烤盘|烤架|量杯|秤|工具|刀|砧板|案板|筷|漏勺|保鲜膜|厨房纸|锡纸|烘焙纸|搅拌机|料理机|破壁机|电饭煲|容器|模具|滤网|^.{0,2}(碗|盘|盆|铲子|勺子|清水|水)$/
function parseItem(raw: string): Ingredient | null {
  if (raw.length > 100) return null
  const text = raw
    .trim()
    .replace(
      /^(\d+(?:\.\d+)?\s*(?:千克|公斤|毫升|kg|ml|g|l|克|斤|升|个|条|片|根|袋|盒|块))\s*(.+)$/i,
      '$2 $1',
    )
    .replace(
      /([一二两三四五六七八九十])(?=[个条片块根瓶只棵勺瓣]$)/g,
      (_, num: string) =>
        String('零一二三四五六七八九十'.indexOf(num === '两' ? '二' : num)),
    )
    .replace(/[（(][^）)]*[）)]/g, '')
    .trim()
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
    /[，。:：；?!！？\/=*]|^注|建议|需要|准备|如果|可以|使用|推荐|最好|用量|其余|例如|一个人|保质期|即可|火候|可能|可额外|可根据|原料|调料|配料|食材/.test(
      name,
    )
  )
    return null
  const [amount, unit] = match
    ? measure(Number(match[2]), match[3])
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
      .replace(/^(主料|辅料|调料|配料)[:：]/, '')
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
export function shoppingList(orders: Order[], stock: Stock[], today: string) {
  const dishes = new Map<string, Order>()
  for (const order of orders) {
    const existing = dishes.get(order.dishId)
    if (existing) existing.quantity += order.quantity
    else dishes.set(order.dishId, { ...order })
  }
  const needs = new Map<string, Ingredient & { sources: string[] }>()
  const missing: string[] = []
  for (const dish of dishes.values()) {
    const items: Ingredient[] = dish.dishRecipeCard
      ? dish.dishRecipeCard.ingredients.map(({ name, amount, unit }) => {
          const [value, normalized] = measure(amount ?? 0, unit)
          return { name: canonical(name), amount: amount === null ? null : value, unit: normalized }
        })
      : ingredients(dish.dishInstructions ?? '')
    if (!items.length) missing.push(dish.dishName)
    for (const item of items) {
      const id = JSON.stringify([item.name, item.unit])
      const group = needs.get(id) ?? { ...item, amount: 0, sources: [] }
      if (!group.sources.includes(dish.dishName)) group.sources.push(dish.dishName)
      group.amount =
        group.amount === null || item.amount === null
          ? null
          : round(
              group.amount +
                (item.roundUp
                  ? Math.ceil(item.amount * dish.quantity)
                  : item.amount * dish.quantity),
            )
      needs.set(id, group)
    }
  }
  const available = new Map<string, Stock[]>()
  for (const item of stock) {
    if (item.quantity === 0 || (item.expiresOn && item.expiresOn < today))
      continue
    const key = canonical(item.name)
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
      else uncertain = true
    }
    const need =
      item.amount === null ? null : Math.max(0, round(item.amount - have))
    return {
      ...item,
      need,
      uncertain,
      stock: matches.map((m) => String(m.quantity ?? '') + (m.unit ?? '')),
      key: JSON.stringify([item.name, item.unit, item.amount, need]),
    }
  })
  return { rows, missing }
}
