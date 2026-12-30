const staples = new Set([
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

export function isStaple(name: string, settings: ReadonlyMap<string, string>) {
  const override = settings.get(stapleKey(name))
  return override === undefined ? staples.has(name) : override === '1'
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

// 仅用于购买参考，不把估算的块、把当成精确库存。
export const clovesPerHead = 10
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
    const count = Math.ceil(need / 8)
    return zh
      ? `约 ${count} 小块`
      : `≈ ${count} small piece${count > 1 ? 's' : ''}`
  }
  if (['小葱', '香葱'].includes(name) && unit === '根') {
    const count = Math.ceil(need / 6)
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
