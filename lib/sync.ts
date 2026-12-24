export const dependencies = {
  home: ['meals', 'pantry', 'members', 'dishes'],
  meals: ['meals', 'members', 'dishes'],
  detail: ['meals', 'members', 'dishes', 'pantry', 'shoppingEnabled'],
  shopping: ['meals', 'shopping', 'pantry', 'dishes', 'shoppingEnabled'],
  wall: ['meals', 'members'],
  dishes: ['dishes'],
  pantry: ['pantry'],
} as const

export type View = keyof typeof dependencies
export type Clock = Record<string, number>

export function revision(view: View, clock: Clock): string {
  return dependencies[view].map((key) => clock[key] ?? 0).join('.')
}
