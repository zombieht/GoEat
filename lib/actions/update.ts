'use server'

import { requireAdmin } from '@/lib/auth/user'
import { checkForUpdate } from '@/lib/update'

export async function checkUpdate() {
  await requireAdmin()
  return checkForUpdate()
}

export async function runUpdate(expected: string) {
  await requireAdmin()
  if (typeof expected !== 'string' || !expected) throw Error('Missing digest')
  return checkForUpdate(expected)
}
