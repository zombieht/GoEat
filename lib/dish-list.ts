import type { Dish } from './db/schema'

export type CoverStatus =
  | 'queued'
  | 'running'
  | 'regenerating'
  | 'retrying'
  | 'paused'
  | 'failed'

export type DishPreview = Pick<
  Dish,
  'id' | 'name' | 'description' | 'imagePath' | 'tags'
> & {
  coverStatus?: CoverStatus | null
  coverStartedAt?: number | null
  hasInstructions: boolean
}
