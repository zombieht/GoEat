import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import Database from 'better-sqlite3'
import {
  decryptApiKey,
  encryptApiKey,
  migrateApiKeys,
} from '../lib/llm/credentials'

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'goeat-key-'))
  const previous = process.env
  process.env = { ...previous, DATA_DIR: dir }
  delete process.env.LLM_ENCRYPTION_KEY
  const file = join(dir, 'llm.secret')
  const path = join(dir, 'app.db')
  const db = new Database(path)
  t.after(() => {
    process.env = previous
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  db.pragma('journal_mode = WAL')
  db.exec('CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT)')
  const get = (key: string) =>
    db.prepare('SELECT value FROM settings WHERE key=?').pluck().get(key) as
      | string
      | undefined
  return { db, file, path, get }
}

test('启动迁移两类凭据，清除明文，重启后仍可读取且不会重复加密', (t) => {
  const { db, file, path, get } = fixture(t)
  db.exec(`INSERT INTO settings VALUES ('llm.apiKey', 'old-text-token'),
    ('llm.image.apiKey', 'old-image-token'), ('llm.image.baseUrl', 'https://example.org')`)
  db.pragma('wal_checkpoint(TRUNCATE)')
  migrateApiKeys(db)
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.equal(get('llm.apiKey'), undefined)
  assert.equal(get('llm.image.apiKey'), undefined)
  assert.equal(readFileSync(path).includes('old-text-token'), false)
  assert.equal(readFileSync(path).includes('old-image-token'), false)
  const text = get('llm.encryptedApiKey')!
  const image = get('llm.image.encryptedApiKey')!
  migrateApiKeys(db)
  assert.equal(get('llm.encryptedApiKey'), text)
  assert.equal(decryptApiKey('text', '', text), 'old-text-token')
  assert.equal(
    decryptApiKey('image', 'https://example.org', image),
    'old-image-token',
  )
  unlinkSync(file)
  assert.throws(() => migrateApiKeys(db))
  assert.equal(existsSync(file), false)
  assert.equal(get('llm.encryptedApiKey'), text)
})

test('外部主密钥不落盘，随机加密，拒绝篡改、错误主密钥和跨用途或地址替换', (t) => {
  const { file } = fixture(t)
  process.env.LLM_ENCRYPTION_KEY = randomBytes(32).toString('hex')
  const encrypted = encryptApiKey('text', 'url', 'token')
  assert.notEqual(encrypted, encryptApiKey('text', 'url', 'token'))
  assert.equal(existsSync(file), false)
  assert.equal(decryptApiKey('text', 'url', encrypted), 'token')
  assert.throws(() => decryptApiKey('image', 'url', encrypted))
  assert.throws(() => decryptApiKey('text', 'other', encrypted))
  const changed =
    encrypted.slice(0, 20) +
    (encrypted[20] === 'a' ? 'b' : 'a') +
    encrypted.slice(21)
  assert.throws(() => decryptApiKey('text', 'url', changed))
  assert.throws(() => decryptApiKey('text', 'url', 'plaintext'))
  process.env.LLM_ENCRYPTION_KEY = randomBytes(32).toString('hex')
  assert.throws(() => decryptApiKey('text', 'url', encrypted))
})

test('空配置无需密钥，损坏的密钥文件或无效环境变量不会触发明文回退', (t) => {
  const { db, file, get } = fixture(t)
  migrateApiKeys(db)
  assert.equal(encryptApiKey('image', '', ''), '')
  assert.equal(existsSync(file), false)
  db.exec("INSERT INTO settings VALUES ('llm.apiKey', 'original')")
  process.env.LLM_ENCRYPTION_KEY = 'invalid'
  assert.throws(() => migrateApiKeys(db))
  assert.equal(existsSync(file), false)
  delete process.env.LLM_ENCRYPTION_KEY
  writeFileSync(file, '')
  assert.throws(() => migrateApiKeys(db))
  assert.equal(get('llm.apiKey'), 'original')
  assert.equal(get('llm.encryptedApiKey'), undefined)
  assert.equal(readFileSync(file, 'utf8'), '')
})
