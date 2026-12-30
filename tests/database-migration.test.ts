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

test('0015 合并重复自动饭局，保留关联数据，手动饭局不受唯一索引限制', (t) => {
  const db = new Database(':memory:')
  t.after(() => db.close())
  const migrations = readMigrationFiles({ migrationsFolder: 'drizzle' })
  for (const migration of migrations.slice(0, 15)) {
    for (const sql of migration.sql) db.exec(sql)
  }
  db.exec(`
    INSERT INTO users(id,name,password_hash) VALUES('u','甲','-');
    INSERT INTO dishes(id,name) VALUES('d','蛋');
    INSERT INTO meal_schedules(id,meal_type,dining_time) VALUES('s','lunch','12:00');
    INSERT INTO meals(id,meal_type,date,dining_time,order_deadline,schedule_id,created_at)
      VALUES('later','lunch','2030-01-01',2,1,'s',20),
            ('first','lunch','2030-01-01',2,1,'s',10),
            ('tie','lunch','2030-01-01',2,1,'s',10),
            ('manual','lunch','2030-01-01',2,1,NULL,10);
    INSERT INTO orders(id,meal_id,dish_id,user_id) VALUES('o','later','d','u');
    INSERT INTO reviews(id,meal_id,user_id,rating)
      VALUES('r','first','u',5),('r2','tie','u',3);
    INSERT INTO shopping_items(meal_id,key) VALUES('tie','rice');
  `)
  for (const sql of migrations[15].sql) db.exec(sql)
  assert.deepEqual(
    db.prepare('SELECT id FROM meals ORDER BY id').pluck().all(),
    ['first', 'manual'],
  )
  assert.deepEqual(db.prepare('SELECT meal_id,rating FROM reviews').all(), [
    { meal_id: 'first', rating: 5 },
  ])
  for (const table of ['orders', 'shopping_items']) {
    assert.deepEqual(
      db
        .prepare('SELECT meal_id FROM ' + table)
        .pluck()
        .all(),
      ['first'],
    )
  }
  assert.deepEqual(db.pragma('foreign_key_check'), [])
  assert.throws(
    () => db.exec("UPDATE meals SET schedule_id='s' WHERE id='manual'"),
    /UNIQUE/,
  )
  const indexes = db
    .prepare("SELECT name FROM sqlite_master WHERE type='index'")
    .pluck()
    .all()
  for (const index of [
    'uniq_meals_schedule_date',
    'idx_orders_dish',
    'idx_orders_meal_created',
    'idx_meals_status_deadline',
    'idx_meals_status_dining',
    'idx_dishes_name',
    'idx_pantry_expires_on',
  ])
    assert.ok(indexes.includes(index), index)
})
