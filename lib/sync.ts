export const dependencies = {
  home: ['meals', 'orders', 'reviews', 'pantry', 'members', 'dishes'],
  meals: ['meals', 'orders', 'reviews', 'members', 'dishes'],
  history: ['history', 'reviews', 'members', 'dishes'],
  // 点菜增量响应按首段比较新旧，其余段变化时重新加载详情。
  detail: [
    'orders',
    'meals',
    'reviews',
    'members',
    'dishes',
    'pantry',
    'shoppingEnabled',
  ],
  shopping: [
    'meals',
    'orders',
    'shopping',
    'pantry',
    'dishes',
    'shoppingEnabled',
  ],
  wall: ['cooks', 'orders', 'reviews', 'members', 'dishes'],
  dishes: ['dishes', 'covers'],
  pantry: ['pantry'],
} as const

export type View = keyof typeof dependencies
export type Clock = Record<string, number>

export function revision(view: View, clock: Clock): string {
  return dependencies[view].map((key) => clock[key] ?? 0).join('.')
}
