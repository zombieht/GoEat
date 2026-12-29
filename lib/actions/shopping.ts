'use server'
import { revalidatePath } from 'next/cache'
import { requireUser } from '@/lib/auth/user'
import {
  applyShoppingChange,
  type ShoppingCommand,
} from '@/lib/services/shopping'

export async function changeShopping(mealId: string, input: ShoppingCommand) {
  await requireUser()
  const res = applyShoppingChange(mealId, input)
  if (!res.ok) return false
  revalidatePath('/meals/' + encodeURIComponent(mealId) + '/shopping')
  return true
}
