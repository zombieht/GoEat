import { cookies, headers } from 'next/headers'
import { SignJWT, jwtVerify } from 'jose'
import { AUTH_SECRET } from '@/lib/env'

const COOKIE = 'goeat_session'
const LEGACY_COOKIE = 'gancook_session'
const MAX_AGE = 60 * 60 * 24 * 30 // 30 天
const secret = new TextEncoder().encode(AUTH_SECRET)

export type SessionPayload = {
  userId: string
  name: string
  isAdmin: boolean
  sv?: number
}

export async function signSession(payload: SessionPayload): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret)
}

export async function verifySession(
  token: string | undefined,
): Promise<SessionPayload | null> {
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, secret)
    const { sv } = payload
    if (
      sv !== undefined &&
      (typeof sv !== 'number' || !Number.isSafeInteger(sv) || sv < 0)
    )
      return null
    return {
      userId: payload.userId as string,
      name: payload.name as string,
      isAdmin: Boolean(payload.isAdmin),
      sv,
    }
  } catch {
    return null
  }
}

/** 在 Server Action 中创建会话（写 httpOnly cookie） */
export async function createSession(
  payload: Required<SessionPayload>,
): Promise<void> {
  const token = await signSession(payload)
  const store = await cookies()
  store.set(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: await shouldUseSecureCookie(),
    path: '/',
    maxAge: MAX_AGE,
  })
  store.delete(LEGACY_COOKIE)
}

function envBool(v: string | undefined): boolean | null {
  if (!v) return null
  if (['1', 'true', 'yes', 'on'].includes(v.toLowerCase())) return true
  if (['0', 'false', 'no', 'off'].includes(v.toLowerCase())) return false
  return null
}

async function shouldUseSecureCookie(): Promise<boolean> {
  const forced = envBool(process.env.COOKIE_SECURE)
  if (forced !== null) return forced

  const h = await headers()
  const forwardedProto = h.get('x-forwarded-proto')?.split(',')[0]?.trim()
  if (forwardedProto) return forwardedProto.toLowerCase() === 'https'

  const forwarded = h.get('forwarded')?.match(/(?:^|[;,]\s*)proto=([^;,]+)/i)
  return forwarded?.[1]?.replace(/^"|"$/g, '').toLowerCase() === 'https'
}

export async function clearSession(): Promise<void> {
  const store = await cookies()
  store.delete(COOKIE)
  store.delete(LEGACY_COOKIE)
}

/** 读取当前会话（服务端组件 / Action 中使用，兼容旧 gancook_session） */
export async function getSession(): Promise<SessionPayload | null> {
  const store = await cookies()
  const primary = await verifySession(store.get(COOKIE)?.value)
  if (primary) return primary
  return verifySession(store.get(LEGACY_COOKIE)?.value)
}

export const SESSION_COOKIE = COOKIE
