import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import Database from 'better-sqlite3'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'

test('database migrations add the nullable dishes.instructions column', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'goeat-migration-'))
  const sqlite = new Database(join(dir, 'app.db'))
  try {
    migrate(drizzle(sqlite), { migrationsFolder: join(process.cwd(), 'drizzle') })
    const columns = sqlite
      .prepare('pragma table_info(dishes)')
      .all() as Array<{ name: string; notnull: number }>
    const instructions = columns.find((column) => column.name === 'instructions')

    assert.deepEqual(instructions && {
      name: instructions.name,
      notnull: instructions.notnull,
    }, {
      name: 'instructions',
      notnull: 0,
    })
  } finally {
    sqlite.close()
  }
})

test('database migrations create pantry, notification and API token tables', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'goeat-migration-'))
  const sqlite = new Database(join(dir, 'app.db'))
  try {
    migrate(drizzle(sqlite), { migrationsFolder: join(process.cwd(), 'drizzle') })
    const tables = (
      sqlite.prepare("select name from sqlite_master where type = 'table'").all() as Array<{ name: string }>
    ).map((t) => t.name)
    for (const name of ['pantry_items', 'notify_channels', 'api_tokens'])
      assert.ok(tables.includes(name), `missing table ${name}`)
    const reminded = (
      sqlite.prepare('pragma table_info(meals)').all() as Array<{ name: string; dflt_value: string }>
    ).find((c) => c.name === 'deadline_reminded')
    assert.equal(reminded?.dflt_value, 'false')
    // 旧数据升级后：已有饭局默认未提醒
    sqlite.prepare("insert into meals (id, meal_type, date, dining_time, order_deadline) values ('m', 'lunch', '2026-01-01', 1, 1)").run()
    assert.equal((sqlite.prepare("select deadline_reminded r from meals where id = 'm'").get() as { r: number }).r, 0)
  } finally {
    sqlite.close()
  }
})

test('0012 迁移保留已有成员，新旧成员的会话版本均从 0 开始', () => {
  const sqlite = new Database(':memory:')
  try {
    const migrations = readMigrationFiles({
      migrationsFolder: join(process.cwd(), 'drizzle'),
    })
    const insert = (id: string) =>
      sqlite
        .prepare('insert into users (id, name, password_hash) values (?, ?, ?)')
        .run(id, id, 'hash')

    for (const [index, migration] of migrations.entries()) {
      if (index === 12) insert('old')
      for (const statement of migration.sql) sqlite.exec(statement)
    }
    insert('new')
    assert.deepEqual(
      sqlite
        .prepare(`select type, [notnull], dflt_value
          from pragma_table_info('users') where name = 'session_version'`)
        .get(),
      { type: 'INTEGER', notnull: 1, dflt_value: '0' },
    )
    assert.deepEqual(
      sqlite.prepare('select id, session_version from users order by id').all(),
      [{ id: 'new', session_version: 0 }, { id: 'old', session_version: 0 }],
    )
  } finally {
    sqlite.close()
  }
})

test('0013 迁移为 notify_channels 新增密文、内网开关和发送状态字段', () => {
  const sqlite = new Database(':memory:')
  try {
    const migrations = readMigrationFiles({
      migrationsFolder: join(process.cwd(), 'drizzle'),
    })
    for (const [index, migration] of migrations.entries()) {
      if (index === 13) {
        sqlite
          .prepare(
            "insert into notify_channels (id, name, type, url, events) values ('c1', '旧群', 'webhook', 'http://192.168.1.10/hook', '[\"cooking\"]')",
          )
          .run()
      }
      for (const statement of migration.sql) sqlite.exec(statement)
    }
    const row = sqlite
      .prepare(
        'select id, url, encrypted_url, allow_private_network, last_sent_at, last_error from notify_channels where id = ?',
      )
      .get('c1')
    assert.deepEqual(row, {
      id: 'c1',
      url: 'http://192.168.1.10/hook',
      encrypted_url: null,
      allow_private_network: 0,
      last_sent_at: null,
      last_error: null,
    })
  } finally {
    sqlite.close()
  }
})

test('0014 迁移为 api_tokens 新增默认 write 权限范围和可空过期时间', () => {
  const sqlite = new Database(':memory:')
  try {
    const migrations = readMigrationFiles({
      migrationsFolder: join(process.cwd(), 'drizzle'),
    })
    for (const [index, migration] of migrations.entries()) {
      if (index === 14) {
        sqlite
          .prepare("insert into users (id, name, password_hash) values ('u1', 'u1', 'h')")
          .run()
        sqlite
          .prepare(
            "insert into api_tokens (id, user_id, name, token_hash, prefix) values ('t1', 'u1', 'old', 'hash1', 'ge_123')",
          )
          .run()
      }
      for (const statement of migration.sql) sqlite.exec(statement)
    }
    const row = sqlite
      .prepare('select id, scope, expires_at from api_tokens where id = ?')
      .get('t1')
    assert.deepEqual(row, { id: 't1', scope: 'write', expires_at: null })
  } finally {
    sqlite.close()
  }
})
