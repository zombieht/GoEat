import type { Dish } from './db/schema'

export type CoverStatus = 'queued' | 'running' | 'retrying' | 'paused' | 'failed'

export type DishPreview = Pick<
  Dish,
  'id' | 'name' | 'description' | 'imagePath' | 'tags'
> & {
  coverStatus?: CoverStatus | null
  hasInstructions: boolean
}
