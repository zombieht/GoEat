import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { revision } from '../lib/sync'
import { readPage } from '../lib/catalog-page'

function fixture() {
  const db = new Database(':memory:')
  migrate(drizzle(db), { migrationsFolder: join(process.cwd(), 'drizzle') })
  db.exec(`
    INSERT INTO users(id,name,password_hash) VALUES('u','Alice','fixture');
    INSERT INTO dishes(id,name,instructions) VALUES('d','rice','full recipe');
    INSERT INTO meals(id,meal_type,date,dining_time,order_deadline)
      VALUES('m','lunch','2026-12-24',100,50);
  `)
  const clock = () =>
    Object.fromEntries(
      db.prepare('SELECT scope,revision FROM sync_clock').raw().all() as [
        string,
        number,
      ][],
    )
  return { db, clock }
}

test('点菜、份数、掌勺、评价和删除都会推动饭局版本', (t) => {
  const { db, clock } = fixture()
  t.after(() => db.close())
  for (const statement of [
    "INSERT INTO orders(id,meal_id,dish_id,user_id) VALUES('o','m','d','u')",
    'UPDATE orders SET quantity=3',
    'DELETE FROM orders',
    "UPDATE meals SET cook_id='u',status='done'",
    "INSERT INTO reviews(id,meal_id,user_id,rating) VALUES('r','m','u',5)",
    'UPDATE reviews SET rating=4',
    'DELETE FROM reviews',
    'DELETE FROM meals',
  ]) {
    const before = clock()
    db.exec(statement)
    for (const view of [
      'home',
      'meals',
      'detail',
      'shopping',
      'wall',
    ] as const) {
      const check =
        statement.includes('reviews') && view === 'shopping'
          ? assert.equal
          : assert.notEqual
      check(revision(view, clock()), revision(view, before), statement)
    }
    assert.equal(revision('dishes', clock()), revision('dishes', before))
  }
})

test('回滚不发出更新，库存只刷新相关页面', (t) => {
  const { db, clock } = fixture()
  t.after(() => db.close())
  const before = clock()
  db.exec('BEGIN; DELETE FROM dishes; ROLLBACK')
  assert.deepEqual(clock(), before)
  db.exec("INSERT INTO pantry_items(id,name) VALUES('p','rice')")
  for (const view of ['home', 'detail', 'pantry'] as const) {
    assert.notEqual(revision(view, clock()), revision(view, before))
  }
  assert.equal(revision('wall', clock()), revision('wall', before))
})

test('菜品列表不包含做法正文，仍可判断做法是否可用', (t) => {
  const { db, clock } = fixture()
  t.after(() => db.close())
  const preview = () => readPage(db, {}).items[0]
  assert.equal(preview().hasInstructions, true)
  assert.ok(!('instructions' in preview()))
  const before = clock()
  db.exec('UPDATE dishes SET instructions=NULL')
  assert.equal(preview().hasInstructions, false)
  assert.notEqual(revision('dishes', clock()), revision('dishes', before))
  assert.notEqual(revision('wall', clock()), revision('wall', before))
})

test('购物进度只通知清单，开关通知饭局，删除饭局和成员时清理关联数据', (t) => {
  const { db, clock } = fixture()
  t.after(() => db.close())
  db.pragma('foreign_keys = ON')
  const start = clock()
  db.exec("INSERT INTO settings(key,value) VALUES('shoppingEnabled','1')")
  const enabled = clock()
  assert.notEqual(revision('detail', start), revision('detail', enabled))
  db.exec(
    "INSERT INTO shopping_items(meal_id,key,label) VALUES('m','a','rice')",
  )
  const added = clock()
  assert.notEqual(revision('shopping', enabled), revision('shopping', added))
  assert.equal(revision('detail', enabled), revision('detail', added))
  db.exec("UPDATE shopping_items SET state='checked'")
  assert.notEqual(revision('shopping', added), revision('shopping', clock()))
  db.exec("INSERT INTO favorites(user_id,dish_id) VALUES('u','d')")
  assert.throws(() =>
    db.exec("INSERT INTO favorites(user_id,dish_id) VALUES('u','d')"),
  )
  db.exec('DELETE FROM users;DELETE FROM meals')
  for (const table of ['favorites', 'shopping_items'])
    assert.equal(db.prepare('SELECT * FROM ' + table).all().length, 0)
})

test('进行中的点菜不清空历史缓存，结束饭局及历史订单变更才刷新', (t) => {
  const { db, clock } = fixture()
  t.after(() => db.close())
  const initial = clock()
  db.exec("UPDATE meals SET title='晚饭'")
  assert.equal(revision('wall', clock()), revision('wall', initial))
  db.exec(
    "INSERT INTO orders(id,meal_id,dish_id,user_id) VALUES('o','m','d','u')",
  )
  assert.equal(revision('history', clock()), revision('history', initial))
  db.exec("UPDATE meals SET status='done'")
  const ended = clock()
  assert.notEqual(revision('history', ended), revision('history', initial))
  db.exec('DELETE FROM orders')
  assert.notEqual(revision('history', clock()), revision('history', ended))
})

test('提醒、密码与会话不触发刷新，姓名和头像更新成员版本', (t) => {
  const { db, clock } = fixture()
  t.after(() => db.close())
  const initial = clock()
  db.exec(`UPDATE meals SET deadline_reminded=1;
    UPDATE users SET password_hash='new',session_version=1`)
  assert.deepEqual(clock(), initial)
  db.exec("UPDATE users SET name='Bob'; UPDATE users SET avatar_path='a.webp'")
  assert.equal(clock().members, initial.members + 2)
})

test('无掌勺的开做、结束、取消、恢复与删除都会刷新贡献墙', (t) => {
  const { db, clock } = fixture()
  t.after(() => db.close())
  for (const statement of [
    "UPDATE meals SET status='cancelled'",
    "UPDATE meals SET status='ordering'",
    "UPDATE meals SET status='cooking'",
    "UPDATE meals SET status='done'",
    'DELETE FROM meals',
    "INSERT INTO meals(id,meal_type,date,dining_time,order_deadline,status) VALUES('n','lunch','2030-01-01',2,1,'done')",
  ]) {
    const before = revision('wall', clock())
    db.exec(statement)
    assert.notEqual(revision('wall', clock()), before, statement)
  }
})
