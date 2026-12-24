import { z } from 'zod'
import { recipeText, type RecipeCard } from './card'

const ingredient = z.object({
  name: z.string().trim().min(1).max(40),
  amount: z.number().positive().max(1_000_000).nullable().default(null),
  unit: z.string().trim().max(16).default(''),
})
const step = z.object({
  title: z.string().trim().max(20).default(''),
  content: z.string().trim().min(1).max(2000),
})
export const cardSchema: z.ZodType<RecipeCard> = z
  .object({
    difficulty: z.number().int().min(1).max(5).nullable().default(null),
    servings: z.string().trim().max(24).default(''),
    ingredients: z.array(ingredient).min(1).max(80),
    steps: z.array(step).min(1).max(60),
  })
  .refine((card) => recipeText(card).length <= 50_000)
