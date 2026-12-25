import assert from 'node:assert/strict'
import test from 'node:test'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { zipSync, strToU8, unzipSync } from 'fflate'
import { openDatabase } from '../lib/db/open'
import { apiDishPage } from '../lib/api/dish-page'
import { familyDay } from '../lib/family-day'
import { streamArchive, withArchive } from '../lib/menu-archive'

test('家庭日期按当地午夜和夏令时切换', () => {
  const shanghai = familyDay('Asia/Shanghai')
  const ny = familyDay('America/New_York')
  const midnight = Date.parse('2026-06-30T16:00:00Z') / 1000
  assert.equal(shanghai(midnight - 1), '2026-06-30')
  assert.equal(shanghai(midnight), '2026-07-01')
  assert.equal(ny(Date.parse('2026-07-01T04:00:00Z') / 1000), '2026-07-01')
  assert.equal(ny(Date.parse('2026-01-01T04:00:00Z') / 1000), '2025-12-31')
})

test('菜品接口保留完整列表，支持稳定游标、精简字段和多词搜索', (t) => {
  const sqlite = openDatabase(':memory:')
  t.after(() => sqlite.close())
  const db = drizzle(sqlite)
  migrate(db, { migrationsFolder: 'drizzle' })
  sqlite.exec(`
    INSERT INTO dishes(id,name,description,tags,instructions,created_at,status) VALUES
      ('a','Apple','新鲜','["水果"]','做法',100,'active'),
      ('b','Café','甜品','["法式"]','做法',100,'active'),
      ('c','果汁',null,'["饮品"]',null,100,'active'),
      ('d','橘子',null,'["水果"]',null,200,'archived');
  `)
  const query = (search: string) => apiDishPage(db, new URLSearchParams(search))
  const all = query('')
  assert.equal(all.paged, false)
  assert.deepEqual(
    all.rows?.map((d) => d.id),
    ['c', 'b', 'a'],
  )
  assert.equal(all.rows?.[1].instructions, '做法')
  const first = query('limit=2&detail=brief')
  assert.equal(first.nextBefore, '100:b')
  assert.ok(!('instructions' in first.rows![0]))
  const last = query('limit=2&before=' + first.nextBefore)
  assert.deepEqual(
    last.rows?.map((d) => d.id),
    ['a'],
  )
  assert.equal(last.nextBefore, null)
  assert.equal(query('q=CAFÉ+甜品&tag=法式').rows?.[0].id, 'b')
  assert.deepEqual(
    query('status=all&tag=水果').rows?.map((d) => d.id),
    ['d', 'a'],
  )
  assert.equal(query('before=oops').error, 'beforeInvalid')
  assert.equal(query('limit=101').error, 'limitInvalid')
})

test('流式导出可被传统解压器解析，按需读取 Unicode 文件名和压缩图片', async () => {
  async function* entries() {
    yield { name: 'images/001.webp', data: strToU8('image') }
    yield { name: 'goeat-menu.json', data: strToU8('{}') }
  }
  const blob = await new Response(streamArchive(entries())).blob()
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
  assert.equal(new TextDecoder().decode(files['images/001.webp']), 'image')
  for (const archive of [
    blob,
    new Blob([new Uint8Array(zipSync({ '分类/鸡蛋.webp': strToU8('image') }))]),
  ]) {
    await withArchive(
      archive,
      (name) => name.endsWith('.webp'),
      async (selected) => {
        assert.equal(selected.size, 1)
        const [read] = selected.values()
        assert.equal((await read()).toString(), 'image')
      },
    )
  }
})

test('下载取消后停止读取后续文件', async () => {
  let started = 0
  async function* entries() {
    for (let i = 0; i < 5; i++) {
      started++
      yield { name: i + '.webp', data: strToU8('test') }
    }
  }
  const reader = streamArchive(entries()).getReader()
  await reader.read()
  await reader.cancel()
  assert.equal(started, 1)
})
