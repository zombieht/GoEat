import assert from 'node:assert/strict'
import test from 'node:test'
import { join } from 'node:path'
import { openDatabase } from '../lib/db/open'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { readCatalog, readPage } from '../lib/catalog-page'
import { createViewCache } from '../lib/view-cache'

function fixture() {
  const sqlite = openDatabase(':memory:')
  migrate(drizzle(sqlite), { migrationsFolder: join(process.cwd(), 'drizzle') })
  const insert = sqlite.prepare(
    'INSERT INTO dishes(id,name,tags,description,status,created_at) VALUES(?,?,?,?,?,123)',
  )
  for (let i = 0; i < 75; i++)
    insert.run(
      String(i).padStart(2, '0'),
      '菜' + i,
      JSON.stringify([i % 2 ? '汤' : '早餐']),
      i === 2 ? 'Hot 100%' : '',
      i === 74 ? 'archived' : 'active',
    )
  return sqlite
}

test('相同创建时间也能稳定分页，分类统计和后续页覆盖全部在售菜品', (t) => {
  const db = fixture()
  t.after(() => db.close())
  const { first, tags, archived } = readCatalog(db, '1')
  assert.equal(first.items.length, 12)
  assert.equal(first.total, 74)
  assert.equal(archived, 1)
  assert.equal(tags.find((x) => x.tag === '汤')?.count, 37)
  const next = readPage(db, {}, 12)
  assert.equal(next.items.length, 30)
  const all = [
    ...first.items,
    ...next.items,
    ...readPage(db, {}, 42).items,
    ...readPage(db, {}, 72).items,
  ]
  assert.equal(all.length, 74)
  assert.equal(new Set(all.map((d) => d.id)).size, 74)
  assert.equal(readPage(db, { archived: true }).items[0].id, '74')
  const plan = db
    .prepare(
      "EXPLAIN QUERY PLAN SELECT id FROM dishes WHERE status='active' ORDER BY created_at DESC,id DESC LIMIT 12",
    )
    .all()
  assert.match(JSON.stringify(plan), /idx_dishes_page/)
  assert.doesNotMatch(JSON.stringify(plan), /TEMP B-TREE/)
})
test('未加载菜品可通过名称、简介和标签联合搜索，收藏和已点只返回指定项', (t) => {
  const db = fixture()
  t.after(() => db.close())
  assert.deepEqual(
    readPage(db, { query: ' HOT  早餐  100% ' }).items.map((d) => d.id),
    ['02'],
  )
  assert.equal(readPage(db, { tag: '汤' }).total, 37)
  assert.equal(readPage(db, { query: '%' }).total, 1)
  assert.equal(readPage(db, { ids: [] }).total, 0)
  assert.deepEqual(
    readPage(db, { ids: ['02', '10', '02', '74'], ranked: true }).items.map(
      (d) => d.id,
    ),
    ['02', '10'],
  )
})
test('页面缓存按成员隔离，在版本、容量或有效期变化时重新查询', () => {
  let calls = 0
  const read = () => ++calls
  const cache = createViewCache(2)
  assert.equal(cache('alice', '0', read), 1)
  assert.equal(cache('alice', '0', read), 1)
  assert.equal(cache('bob', '0', read), 2)
  assert.equal(cache('alice', '1', read), 3)
  assert.equal(cache('carol', '0', read), 4)
  assert.equal(cache('bob', '0', read), 5)
  const expired = createViewCache(1, 0)
  assert.notEqual(expired('a', '0', read), expired('a', '0', read))
})

test('菜名别称、菜谱食材与多词筛选共用同一分页范围', (t) => {
  const db = fixture()
  t.after(() => db.close())
  db.exec(`
    UPDATE dishes SET name='西红柿炒鸡蛋',instructions='食材：洋芋 50 克' WHERE id='02';
    UPDATE dishes SET name='番茄炒蛋',recipe_card='{"ingredients":[{"name":"马铃薯"}]}' WHERE id='03';
    UPDATE dishes SET name='番茄炒蛋' WHERE id='74';
  `)
  for (const query of [
    '番茄炒蛋',
    '西红柿炒鸡蛋',
    '鸡蛋番茄',
    '土豆',
    '番茄 洋芋',
  ]) {
    const result = readPage(db, { query }, 1, 1)
    assert.equal(result.total, 2, query)
    assert.deepEqual(
      result.items.map((item) => item.id),
      ['02'],
    )
  }
  assert.equal(readPage(db, { query: '番茄炒蛋', tag: '汤' }).total, 1)
  assert.equal(readPage(db, { query: '番茄炒蛋', archived: true }).total, 1)
  assert.equal(readPage(db, { query: '番茄炒蛋', ids: ['01'] }).total, 0)
})
