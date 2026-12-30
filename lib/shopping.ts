import { isTraceCookingUnit } from './pantry'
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
  trace?: boolean
  roundUp?: boolean
  name: string
  amount: number | null
  unit: string
}

const aliases = new Map(
  Object.entries({
    细砂糖: '白糖',
    白砂糖: '白糖',
    绵白糖: '白糖',
    砂糖: '白糖',
    食盐: '盐',
    食用盐: '盐',
    精盐: '盐',
    盐巴: '盐',
    海盐: '盐',
    食用植物油: '食用油',
    植物油: '食用油',
    色拉油: '食用油',
    菜油: '菜籽油',
    芝麻香油: '香油',
    麻油: '香油',
    生抽酱油: '生抽',
    老抽酱油: '老抽',
    耗油: '蚝油',
    蕃茄酱: '番茄酱',
    黑椒粉: '黑胡椒粉',
    蒜: '大蒜',
    蒜头: '大蒜',
    蒜瓣: '大蒜',
    蒜末: '大蒜',
    蒜片: '大蒜',
    蒜蓉: '大蒜',
    蒜泥: '大蒜',
    蒜仔: '大蒜',
    姜: '生姜',
    老姜: '生姜',
    姜片: '生姜',
    姜丝: '生姜',
    姜末: '生姜',
    生姜片: '生姜',
    生姜末: '生姜',
    香葱: '小葱',
    小香葱: '小葱',
    青葱: '小葱',
    葱花: '小葱',
    小葱花: '小葱',
    大葱葱白: '大葱',
    葱段: '葱',
    葱末: '葱',
    小米椒: '小米辣',
    白洋葱: '洋葱',
    番茄: '西红柿',
    马铃薯: '土豆',
    猪五花肉: '五花肉',
    纯牛奶: '牛奶',
    鲜牛奶: '牛奶',
    全脂牛奶: '牛奶',
  }),
)

function stripNotes(raw: string) {
  return raw.replace(/[（(][^）)]*[）)]/g, '').trim()
}

export function canonicalIngredient(raw: string) {
  const key = stripNotes(raw).toLowerCase()
  return aliases.get(key) ?? key
}

// 只匹配完整名称，保留矿泉水、苏打水、水淀粉等食材。
const cookingWater =
  /^(?:水|清水|热水|冷水|温水|冰水|凉水|开水|白开水|凉白开水?|温开水|饮用水|自来水|过滤水|纯净水|沸水)$/
const noise = new Set([
  '蒜臼',
  '葱姜水',
  '葱姜花椒水',
  '蒜水',
  '大匙来精准确定用料的量',
  '必须水油炒',
  '不加水融化会很慢',
  '将蒜瓣拍碎后去皮',
  '将水分滤干',
  '将指天椒去蒂',
  '将干辣椒碾碎',
])

export function isNonShoppingItem(name: string): boolean {
  const key = stripNotes(name)
  if (!key || noise.has(key) || /备用$|^拍散|^厨房用/.test(key)) return true
  const choices = key.split(/\s*或\s*/)
  return (
    cookingWater.test(choices[0]) &&
    choices.every((choice) => choice === '高汤' || cookingWater.test(choice))
  )
}

const eggParts = new Map<string, 'whole' | 'yolk' | 'white'>([
  ['鸡蛋', 'whole'],
  ['全蛋', 'whole'],
  ['新鲜鸡蛋', 'whole'],
  ['土鸡蛋', 'whole'],
  ['草鸡蛋', 'whole'],
  ['无菌鸡蛋', 'whole'],
  ['蛋黄', 'yolk'],
  ['鸡蛋黄', 'yolk'],
  ['蛋清', 'white'],
  ['蛋白', 'white'],
  ['鸡蛋清', 'white'],
])

function isCountUnit(unit: string) {
  return /^(个|颗|枚|只)$/.test(unit.trim())
}

export { isCountUnit as isEggCountUnit }

function measure(name: string, n: number, unit: string): [number, string] {
  const normalized = unit.trim().toLowerCase()
  if (isCountUnit(normalized)) return [n, '个']
  switch (normalized) {
    case '棵':
      return [n, /^(香菜|小葱|葱)$/.test(name) ? '根' : '棵']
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
      return [n, normalized]
  }
}

const quantity =
  /^([^\d~～+\-/]{1,24}?)\s*[=:：]?\s*(?:大约|约)?\s*(\d+(?:\.\d+)?)\s*(千克|公斤|毫升|kg|ml|g|l|克|斤|升|个|条|颗|粒|片|盒|瓶|块|包|袋|只|根|支|把|头|瓣|枚|勺|张|杯|罐|棵|碗)\s*(?:[×*x]\s*份数)?[，。]?(?:向上取整)?$/i
const tools =
  /盘|盆|碗|机$|勺子|吧勺|纸$|杯|计时器|定时器|打蛋器|压汁器|过滤袋|锅$|锅铲|锅盖|电蒸炉|刷子|碟子?$|蒸架|蒸笼|笊篱|微波炉|冰箱|烤箱|空气炸|烤盘|烤架|量杯|秤|工具|刀|砧板|案板|筷|漏勺|保鲜膜|厨房纸|锡纸|烘焙纸|搅拌机|料理机|破壁机|电饭煲|容器|模具|滤网|^.{0,2}(碗|盘|盆|铲子|勺子)$/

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
  const text = stripNotes(raw)
    .replace(/^一个鸡蛋的鸡蛋清$/, '鸡蛋清 1 个')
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
    isNonShoppingItem(name) ||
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
  // 旧文本菜谱的微量用法仍按未知数量合并，保留历史清单键。
  const suffix = !match && text.match(/(?:\d\s*([a-z\p{Script=Han}]+)|(少许|适量))[，。]?$/iu)
  const trace = suffix && isTraceCookingUnit(suffix[1] ?? suffix[2])
  return { name: canonicalIngredient(name), amount, unit, ...(trace && { trace: true }) }
}

// 只解析食材段落，避免计入烹饪步骤中的数字。
export function ingredients(text: string) {
  const items: Ingredient[] = []
  const first = new Map<string, Ingredient>()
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
    const clean = stripNotes(value).replace(/，向上取整/g, '')
    for (const part of clean.split(/[、,，;；+]/)) {
      const item = parseItem(part)
      if (!item) continue
      const old = first.get(item.name)
      if (section === 'amounts' && (!old || item.amount === null)) continue
      if (plain.includes('向上取整') && item.amount !== null)
        item.roundUp = true
      // 计算段只补齐缺失用量，食材段中不同用途的明确用量则分别保留。
      if (!old) {
        first.set(item.name, item)
        items.push(item)
      } else if (old.amount === null) {
        if (item.amount !== null) delete old.trace
        Object.assign(old, item)
      } else if (section === 'ingredients' && item.amount !== null) {
        items.push(item)
      }
    }
  }
  return items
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
    Ingredient & { sources: string[]; displayUnit: string; uncertain?: boolean }
  >()
  const eggs = { whole: 0, yolk: 0, white: 0 }
  const missing: string[] = []
  for (const dish of dishes.values()) {
    const items: Ingredient[] =
      dish.dishRecipeCard?.ingredients.filter(
        (item) => !isNonShoppingItem(item.name),
      ) ?? ingredients(dish.dishInstructions ?? '')
    if (!items.length) missing.push(dish.dishName)
    for (const item of items) {
      const ingredient = canonicalIngredient(item.name)
      const part = isCountUnit(item.unit)
        ? eggParts.get(ingredient)
        : undefined
      const name = part ? '鸡蛋' : ingredient
      const displayUnit = item.unit
      const [value, unit] = measure(name, item.amount ?? 0, displayUnit)
      const id = JSON.stringify([name, unit])
      const group = needs.get(id) ?? {
        name,
        unit,
        displayUnit,
        amount: 0,
        sources: [] as string[],
      }
      if (item.trace) group.trace = true
      // 同单位保留原方写法。混合单位采用共同计量单位，避免舍入后少买。
      if (group.displayUnit !== displayUnit) group.displayUnit = unit
      if (!group.sources.includes(dish.dishName))
        group.sources.push(dish.dishName)
      if (item.amount === null || group.amount === null) {
        group.amount = null
      } else {
        const amount = item.roundUp ? Math.ceil(value) : value
        if (part) {
          // 整顿饭共用分离出的蛋黄和蛋清，按用量较多的一侧购买。
          eggs[part] += amount
          group.amount = round(eggs.whole + Math.max(eggs.yolk, eggs.white))
        } else {
          group.amount = round(group.amount + amount)
        }
      }
      needs.set(id, group)
    }
  }
  // 等所有菜谱汇总后，再把「适量」的来源并入第一条明确用量，避免重复计入。
  for (const group of needs.values()) {
    if (group.amount === null) continue
    const key = JSON.stringify([group.name, ''])
    const unspecified = needs.get(key)
    if (unspecified?.amount !== null) continue
    group.sources = [...new Set([...group.sources, ...unspecified.sources])]
    group.uncertain = true
    needs.delete(key)
  }
  const available = new Map<string, Stock[]>()
  const depleted = new Set<string>()
  for (const item of stock) {
    const key = canonicalIngredient(item.name)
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
    let uncertain = item.amount === null || !!item.uncertain
    for (const match of matches) {
      const [qty, unit] = measure(
        item.name,
        match.quantity ?? 0,
        match.unit ?? '',
      )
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
    const [factor] = measure(item.name, 1, item.displayUnit)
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
