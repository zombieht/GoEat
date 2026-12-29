import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type Database from 'better-sqlite3'
import type { ModelKind } from './config'

/** 与会话密钥独立。解密时绝不生成替代密钥，也不使用临时密钥。 */
function masterKey(create: boolean): Buffer {
  let value = process.env.LLM_ENCRYPTION_KEY
  if (!value) {
    const file = join(
      process.env.DATA_DIR || join(process.cwd(), 'data'),
      'llm.secret',
    )
    try {
      value = readFileSync(file, 'utf8').trim()
    } catch (error) {
      if (!create || (error as NodeJS.ErrnoException).code !== 'ENOENT')
        throw error
      mkdirSync(dirname(file), { recursive: true })
      try {
        writeFileSync(file, randomBytes(32).toString('hex'), {
          flag: 'wx',
          mode: 0o600,
          flush: true,
        })
      } catch (writeError) {
        if ((writeError as NodeJS.ErrnoException).code !== 'EEXIST')
          throw writeError
      }
      value = readFileSync(file, 'utf8').trim()
    }
  }
  if (!/^[0-9a-f]{64}$/i.test(value))
    throw new Error('INVALID_LLM_ENCRYPTION_KEY')
  return Buffer.from(value, 'hex')
}

export function encryptSecret(aad: Buffer, plaintext: string): string {
  if (!plaintext) return ''
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', masterKey(true), iv)
  cipher.setAAD(aad)
  const data = Buffer.concat([
    iv,
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ])
  return 'v1:' + data.toString('base64url')
}

export function decryptSecret(aad: Buffer, ciphertext: string): string {
  if (!ciphertext) return ''
  const data = Buffer.from(ciphertext.slice(3), 'base64url')
  if (data.length <= 28 || 'v1:' + data.toString('base64url') !== ciphertext) {
    throw new Error('INVALID_LLM_CIPHERTEXT')
  }
  const decipher = createDecipheriv(
    'aes-256-gcm',
    masterKey(false),
    data.subarray(0, 12),
  )
  decipher.setAAD(aad)
  decipher.setAuthTag(data.subarray(-16))
  return Buffer.concat([
    decipher.update(data.subarray(12, -16)),
    decipher.final(),
  ]).toString('utf8')
}

function context(kind: ModelKind, baseUrl: string) {
  return Buffer.from(JSON.stringify(['goeat-llm-v1', kind, baseUrl]))
}

export function encryptApiKey(
  kind: ModelKind,
  baseUrl: string,
  key: string,
): string {
  return encryptSecret(context(kind, baseUrl), key)
}

export function decryptApiKey(
  kind: ModelKind,
  baseUrl: string,
  value: string,
): string {
  return decryptSecret(context(kind, baseUrl), value)
}

/** 旧版明文和新版密文使用不同字段，避免降级后将密文发给供应商。 */
export function migrateApiKeys(sqlite: Database.Database) {
  sqlite.pragma('secure_delete = ON')
  const read = sqlite
    .prepare('SELECT value FROM settings WHERE key = ?')
    .pluck()
  const get = (key: string) =>
    (read.get(key) as string | null | undefined) ?? ''
  const insert = sqlite.prepare(
    'INSERT OR REPLACE INTO settings(key,value) VALUES (?,?)',
  )
  const remove = sqlite.prepare('DELETE FROM settings WHERE key = ?')
  const changed = sqlite
    .transaction(() => {
      // 交叉校验已加密的通知渠道，防止恢复数据库缺主密钥时生成第二把密钥。
      const hasNotifyTable = sqlite
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'notify_channels'",
        )
        .get()
      if (hasNotifyTable) {
        const cols = sqlite
          .prepare('PRAGMA table_info(notify_channels)')
          .all() as Array<{ name: string }>
        if (cols.some((c) => c.name === 'encrypted_url')) {
          const encryptedChannels = sqlite
            .prepare(
              'SELECT id, encrypted_url AS encryptedUrl FROM notify_channels WHERE encrypted_url IS NOT NULL AND encrypted_url != ?',
            )
            .all('') as Array<{ id: string; encryptedUrl: string }>
          for (const ch of encryptedChannels) {
            decryptSecret(
              Buffer.from(JSON.stringify(['goeat-notify-v1', ch.id])),
              ch.encryptedUrl,
            )
          }
        }
      }
      // 先校验所有现存密文，防止还原数据库时因缺少原主密钥生成第二把密钥。
      const models = (['text', 'image'] as const).map((kind) => {
        const prefix = kind === 'text' ? 'llm.' : 'llm.image.'
        const plain = prefix + 'apiKey'
        const encrypted = prefix + 'encryptedApiKey'
        const baseUrl = get(prefix + 'baseUrl')
        const key = get(plain)
        const ciphertext = get(encrypted)
        if (ciphertext) {
          decryptApiKey(kind, baseUrl, ciphertext)
          if (key) throw new Error('LLM_CREDENTIAL_CONFLICT')
        }
        return { kind, plain, encrypted, baseUrl, key }
      })
      let removed = 0
      for (const { kind, plain, encrypted, baseUrl, key } of models) {
        if (key) insert.run(encrypted, encryptApiKey(kind, baseUrl, key))
        removed += remove.run(plain).changes
      }
      return removed
    })
    .immediate()
  if (changed) sqlite.pragma('wal_checkpoint(TRUNCATE)')
}
