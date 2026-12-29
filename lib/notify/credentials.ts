import type Database from 'better-sqlite3'
import type { NotifyChannel } from '@/lib/db/schema'
import {
  decryptApiKey,
  decryptSecret,
  encryptSecret,
} from '@/lib/llm/credentials'
import { assertSafeRemoteUrl } from '@/lib/recipe/ssrf'
import { validChannelUrl } from './format'

function channelContext(id: string): Buffer {
  return Buffer.from(JSON.stringify(['goeat-notify-v1', id]))
}

export function encryptChannelUrl(id: string, url: string): string {
  return encryptSecret(channelContext(id), url)
}

export function decryptChannelUrl(id: string, encryptedUrl: string): string {
  return decryptSecret(channelContext(id), encryptedUrl)
}

/** 仅保留协议和主机用于前端脱敏展示，不暴露路径或查询参数中的令牌。 */
export function maskChannelUrl(raw: string): string {
  try {
    const u = new URL(raw)
    const hasDetails =
      (u.pathname && u.pathname !== '/') || Boolean(u.search) || Boolean(u.hash)
    return `${u.protocol}//${u.host}${hasDetails ? '/…' : ''}`
  } catch {
    return ''
  }
}

/** 判断地址是否需要显式开启「允许 HTTP 或内网地址」开关。 */
export function needsPrivateNetworkForUrl(raw: string): boolean {
  try {
    const u = new URL(raw)
    if (u.protocol !== 'https:') return true
    assertSafeRemoteUrl(u)
    return false
  } catch {
    return true
  }
}

export function validateChannelEndpoint(
  raw: string,
  allowPrivateNetwork: boolean,
): { ok: true; url: string } | { ok: false; code: 'url' | 'unsafe' } {
  const normalized = validChannelUrl(raw)
  if (!normalized) return { ok: false, code: 'url' }
  if (!allowPrivateNetwork && needsPrivateNetworkForUrl(normalized)) {
    return { ok: false, code: 'unsafe' }
  }
  return { ok: true, url: normalized }
}

export type ResolvedChannelUrl =
  | { ok: true; url: string }
  | { ok: false; unavailable: boolean }

export function resolveChannelUrl(
  channel: Pick<NotifyChannel, 'id' | 'url' | 'encryptedUrl'>,
): ResolvedChannelUrl {
  if (channel.encryptedUrl) {
    try {
      const url = decryptChannelUrl(channel.id, channel.encryptedUrl)
      return url ? { ok: true, url } : { ok: false, unavailable: false }
    } catch {
      return { ok: false, unavailable: true }
    }
  }
  if (channel.url) return { ok: true, url: channel.url }
  return { ok: false, unavailable: false }
}

export type PublicNotifyChannel = {
  id: string
  name: string
  type: NotifyChannel['type']
  enabled: boolean
  events: NotifyChannel['events']
  allowPrivateNetwork: boolean
  urlMask: string
  urlConfigured: boolean
  urlUnavailable: boolean
  lastSentAt: number | null
  lastError: string | null
  createdAt: number
}

export function toPublicNotifyChannel(
  channel: NotifyChannel,
): PublicNotifyChannel {
  const resolved = resolveChannelUrl(channel)
  return {
    id: channel.id,
    name: channel.name,
    type: channel.type,
    enabled: channel.enabled,
    events: channel.events,
    allowPrivateNetwork: channel.allowPrivateNetwork,
    urlMask: resolved.ok ? maskChannelUrl(resolved.url) : '',
    urlConfigured: resolved.ok || resolved.unavailable,
    urlUnavailable: !resolved.ok && resolved.unavailable,
    lastSentAt: channel.lastSentAt,
    lastError: channel.lastError,
    createdAt: channel.createdAt,
  }
}

/**
 * 将旧版明文通知渠道地址迁移为 AES-256-GCM 密文：
 * - 先校验现有 LLM 与通知密文均可解密，防止缺少主密钥时生成第二把密钥。
 * - 若旧明文地址为 HTTP 或私网地址，自动启用 allow_private_network 保持平滑升级。
 */
export function migrateNotifyChannelUrls(sqlite: Database.Database): void {
  sqlite.pragma('secure_delete = ON')
  const readSetting = sqlite
    .prepare('SELECT value FROM settings WHERE key = ?')
    .pluck()
  const getSetting = (key: string) =>
    (readSetting.get(key) as string | null | undefined) ?? ''

  const rows = sqlite
    .prepare(
      'SELECT id, url, encrypted_url AS encryptedUrl, allow_private_network AS allowPrivateNetwork FROM notify_channels',
    )
    .all() as Array<{
    id: string
    url: string
    encryptedUrl: string | null
    allowPrivateNetwork: number
  }>

  const update = sqlite.prepare(
    'UPDATE notify_channels SET url = ?, encrypted_url = ?, allow_private_network = ? WHERE id = ?',
  )

  const changed = sqlite
    .transaction(() => {
      // 交叉校验已存在的 LLM 密文，避免还原数据库缺主密钥时覆盖生成新密钥。
      for (const kind of ['text', 'image'] as const) {
        const prefix = kind === 'text' ? 'llm.' : 'llm.image.'
        const ciphertext = getSetting(prefix + 'encryptedApiKey')
        if (ciphertext) {
          decryptApiKey(kind, getSetting(prefix + 'baseUrl'), ciphertext)
        }
      }
      // 校验已加密的通知渠道。
      for (const row of rows) {
        if (row.encryptedUrl) {
          decryptChannelUrl(row.id, row.encryptedUrl)
          if (row.url) throw new Error('NOTIFY_CREDENTIAL_CONFLICT')
        }
      }
      let migrated = 0
      for (const row of rows) {
        if (!row.url) continue
        const encrypted = encryptChannelUrl(row.id, row.url)
        const allowPrivate =
          row.allowPrivateNetwork || needsPrivateNetworkForUrl(row.url) ? 1 : 0
        migrated += update.run('', encrypted, allowPrivate, row.id).changes
      }
      return migrated
    })
    .immediate()

  if (changed) sqlite.pragma('wal_checkpoint(TRUNCATE)')
}
