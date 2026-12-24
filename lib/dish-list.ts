import type { Dish } from './db/schema'

export type DishPreview = Pick<
  Dish,
  'id' | 'name' | 'description' | 'imagePath' | 'tags'
> & {
  hasInstructions: boolean
}
