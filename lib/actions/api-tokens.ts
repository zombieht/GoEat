'use server'

import { revalidatePath } from 'next/cache'
import { getCurrentUser } from '@/lib/auth/user'
import { getT } from '@/lib/i18n/server'
import {
  API_TOKEN_SCOPES,
  issueToken,
  listTokens,
  revokeToken,
  type ApiTokenScope,
} from '@/lib/api/tokens'

const MAX_TOKENS = 10
const ALLOWED_EXPIRY_DAYS = new Set<number | null>([null, 7, 30, 90, 365])

/** 新建令牌：明文只返回这一次 */
export async function createApiToken(
  name: string,
  options?: { scope?: ApiTokenScope; expiresInDays?: number | null },
): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  const t = await getT()
  const me = await getCurrentUser()
  if (!me) return { ok: false, error: t('err.loginRequired') }
  if (listTokens(me.id).length >= MAX_TOKENS)
    return { ok: false, error: t('api.err.tooMany', { n: MAX_TOKENS }) }
  const scope: ApiTokenScope =
    options?.scope && API_TOKEN_SCOPES.includes(options.scope)
      ? options.scope
      : 'write'
  const expiresInDays =
    options?.expiresInDays === undefined ? null : options.expiresInDays
  if (!ALLOWED_EXPIRY_DAYS.has(expiresInDays)) {
    return { ok: false, error: t('err.saveFailed') }
  }
  const { token } = issueToken(me.id, String(name ?? ''), {
    scope,
    expiresInDays,
  })
  revalidatePath('/me/api')
  return { ok: true, token }
}

export async function deleteApiToken(
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const t = await getT()
  const me = await getCurrentUser()
  if (!me) return { ok: false, error: t('err.loginRequired') }
  revokeToken(me.id, id)
  revalidatePath('/me/api')
  return { ok: true }
}
