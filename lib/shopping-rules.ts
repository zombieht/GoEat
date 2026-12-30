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
    洋芋: '土豆',
    地瓜: '红薯',
    番薯: '红薯',
    圆白菜: '包菜',
    卷心菜: '包菜',
    甘蓝: '包菜',
    芫荽: '香菜',
    苞谷: '玉米',
    番茄: '西红柿',
    马铃薯: '土豆',
    猪五花肉: '五花肉',
    纯牛奶: '牛奶',
    鲜牛奶: '牛奶',
    全脂牛奶: '牛奶',
  }),
)

export function stripNotes(raw: string) {
  return raw.replace(/[（(][^）)]*[）)]/g, '').trim()
}

export function canonicalIngredient(raw: string) {
  const key = stripNotes(raw).toLowerCase()
  return aliases.get(key) ?? key
}

const synonymGroups = new Map<string, string[]>()
for (const [alias, name] of aliases) {
  const group = synonymGroups.get(name) ?? [name]
  group.push(alias)
  synonymGroups.set(name, group)
}

export function ingredientAliases(name: string): readonly string[] {
  const key = canonicalIngredient(name)
  return synonymGroups.get(key) ?? (key ? [key] : [])
}

const staples = new Set([
  '淀粉',
  '生粉',
  '玉米淀粉',
  '土豆淀粉',
  '豆瓣酱',
  '番茄酱',
  '橄榄油',
  '蒸鱼豉油',
  '五香粉',
  '孜然粉',
  '花椒粉',
  '花椒',
  '八角',
  '桂皮',
  '香叶',
  '辣椒面',
  '胡椒',
  'salt',
  'sugar',
  'oil',
  'vinegar',
  'soy sauce',
  'pepper',
  '盐',
  '糖',
  '白糖',
  '白砂糖',
  '细砂糖',
  '冰糖',
  '黄冰糖',
  '红糖',
  '黑糖',
  '生抽',
  '老抽',
  '酱油',
  '醋',
  '米醋',
  '陈醋',
  '白醋',
  '香醋',
  '黑醋',
  '油',
  '食用油',
  '植物油',
  '玉米油',
  '色拉油',
  '菜籽油',
  '花生油',
  '香油',
  '芝麻油',
  '料酒',
  '蚝油',
  '胡椒粉',
  '白胡椒粉',
  '黑胡椒粉',
  '鸡精',
  '鸡粉',
  '味精',
])
const aromatics = new Set([
  '葱',
  '小葱',
  '香葱',
  '大葱',
  '葱花',
  '生姜',
  '大蒜',
  '香菜',
  '小米辣',
])

export function stapleKey(name: string) {
  return 'shopping.staple.' + name
}

export function isStaple(name: string, settings?: ReadonlyMap<string, string>) {
  const key = canonicalIngredient(name)
  const override = settings?.get(stapleKey(key))
  return override === undefined ? staples.has(key) : override === '1'
}

export type ShoppingState = 'auto' | 'open' | 'checked' | 'hidden'

export function shoppingSection(row: {
  key: string
  name: string
  state: ShoppingState
  need: number | null
  staple: boolean
  shortage: boolean
}) {
  if (row.state === 'hidden') return 'hidden'
  if (row.key.startsWith('manual:')) return 'manual'
  if (row.need === 0 && row.state === 'auto') return 'stocked'
  if (row.staple && !row.shortage && row.state === 'auto') return 'staples'
  return aromatics.has(row.name) ? 'aromatics' : 'food'
}

export const clovesPerHead = 10
export const slicesPerGinger = 8
export const stemsPerBunch = 6

export function roundQuantity(value: number) {
  return Number(value.toFixed(6))
}

export function isCountUnit(unit: string) {
  return /^(个|颗|枚|只|pcs)$/i.test(unit.trim())
}

// 按标准食材名换算。仅为指定食材换算市售单位，不推测单个食材的重量。
export function pantryMeasure(
  name: string,
  unit: string | null,
): [string, number] {
  const key = unit?.trim().toLowerCase() ?? ''
  if (isCountUnit(key)) return ['个', 1]
  if (name === '大蒜' && key === '头') return ['瓣', clovesPerHead]
  if (name === '生姜' && key === '块') return ['片', slicesPerGinger]
  if (/^(香菜|小葱|葱)$/.test(name)) {
    if (key === '棵') return ['根', 1]
    if (key === '把') return ['根', stemsPerBunch]
  }
  switch (key) {
    case '千克':
    case '公斤':
    case 'kg':
      return ['克', 1000]
    case '斤':
      return ['克', 500]
    case '两':
      return ['克', 50]
    case 'lb':
      return ['克', 453.592]
    case 'g':
      return ['克', 1]
    case '升':
    case 'l':
      return ['毫升', 1000]
    case 'ml':
      return ['毫升', 1]
    default:
      return [key, 1]
  }
}

export function purchaseHint(
  name: string,
  need: number | null,
  unit: string,
  zh: boolean,
) {
  if (!need) return ''
  if (name === '大蒜' && unit === '瓣') {
    const count = Math.ceil(need / clovesPerHead)
    return zh ? `约 ${count} 头` : `≈ ${count} head${count > 1 ? 's' : ''}`
  }
  if (name === '生姜' && unit === '片') {
    const count = Math.ceil(need / slicesPerGinger)
    return zh
      ? `约 ${count} 小块`
      : `≈ ${count} small piece${count > 1 ? 's' : ''}`
  }
  if (['小葱', '香葱'].includes(name) && unit === '根') {
    const count = Math.ceil(need / stemsPerBunch)
    return zh
      ? `约 ${count} 小把`
      : `≈ ${count} small bunch${count > 1 ? 'es' : ''}`
  }
  return ''
}

export function manualItem(key: string, name: string, state: ShoppingState) {
  return {
    name,
    key,
    state,
    sources: [] as string[],
    stock: [] as string[],
    unit: '',
    amount: null,
    need: null,
    uncertain: false,
    staple: false,
    shortage: false,
    displayUnit: '',
    displayAmount: null,
    displayNeed: null,
  }
}
