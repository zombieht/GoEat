import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { and, desc, eq } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { apiTokens, users, type User } from '@/lib/db/schema'
import { nowSec } from '@/lib/time'

export const API_TOKEN_SCOPES = ['read', 'write'] as const
export type ApiTokenScope = (typeof API_TOKEN_SCOPES)[number]

const PREFIX = 'ge_'
const LEGACY_PREFIX = 'gck_'
const ACCEPTED_PREFIXES = [PREFIX, LEGACY_PREFIX] as const
// lastUsedAt 不必每次都写库
const TOUCH_INTERVAL_SEC = 60

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export type IssueTokenOptions = {
  scope?: ApiTokenScope
  /** 有效天数；null 或省略表示永不过期 */
  expiresInDays?: number | null
}

/** 生成新令牌；明文只在这里返回一次 */
export function issueToken(
  userId: string,
  name: string,
  options: IssueTokenOptions = {},
): { id: string; token: string; scope: ApiTokenScope; expiresAt: number | null } {
  const scope: ApiTokenScope = options.scope === 'read' ? 'read' : 'write'
  const days = options.expiresInDays
  const expiresAt =
    typeof days === 'number' && Number.isInteger(days) && days > 0
      ? nowSec() + days * 86400
      : null
  const token = PREFIX + randomBytes(24).toString('base64url')
  const row = db
    .insert(apiTokens)
    .values({
      userId,
      name: name.trim().slice(0, 30) || 'API',
      tokenHash: hashToken(token),
      prefix: token.slice(0, PREFIX.length + 6),
      scope,
      expiresAt,
    })
    .returning({ id: apiTokens.id })
    .get()
  return { id: row.id, token, scope, expiresAt }
}

export function listTokens(userId: string) {
  return db
    .select({
      id: apiTokens.id,
      name: apiTokens.name,
      prefix: apiTokens.prefix,
      scope: apiTokens.scope,
      expiresAt: apiTokens.expiresAt,
      lastUsedAt: apiTokens.lastUsedAt,
      createdAt: apiTokens.createdAt,
    })
    .from(apiTokens)
    .where(eq(apiTokens.userId, userId))
    .orderBy(desc(apiTokens.createdAt))
    .all()
}

export function revokeToken(userId: string, id: string): boolean {
  return (
    db
      .delete(apiTokens)
      .where(and(eq(apiTokens.id, id), eq(apiTokens.userId, userId)))
      .run().changes > 0
  )
}

export type TokenAuth = {
  user: User
  scope: ApiTokenScope
}

/** 从请求头取令牌对应的用户与权限范围，已过期的令牌直接拒绝 */
export function authFromRequest(req: Request): TokenAuth | null {
  const auth = req.headers.get('authorization') ?? ''
  const token = (
    /^Bearer\s+(.+)$/i.exec(auth)?.[1] ??
    req.headers.get('x-api-key') ??
    ''
  ).trim()
  if (
    !ACCEPTED_PREFIXES.some((p) => token.startsWith(p)) ||
    token.length > 100
  )
    return null
  const row = db
    .select({
      tokenId: apiTokens.id,
      scope: apiTokens.scope,
      expiresAt: apiTokens.expiresAt,
      lastUsedAt: apiTokens.lastUsedAt,
      user: users,
    })
    .from(apiTokens)
    .innerJoin(users, eq(apiTokens.userId, users.id))
    .where(eq(apiTokens.tokenHash, hashToken(token)))
    .get()
  if (!row) return null
  const now = nowSec()
  if (row.expiresAt !== null && row.expiresAt <= now) return null
  if (!row.lastUsedAt || now - row.lastUsedAt > TOUCH_INTERVAL_SEC) {
    db.update(apiTokens)
      .set({ lastUsedAt: now })
      .where(eq(apiTokens.id, row.tokenId))
      .run()
  }
  return { user: row.user, scope: row.scope }
}

/** 兼容 helper：仅返回令牌对应的用户 */
export function userFromRequest(req: Request): User | null {
  return authFromRequest(req)?.user ?? null
}
