import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import Database from 'better-sqlite3'
import { createChangeFeed } from '../lib/change-feed'

test('多个监听者共享一次 WAL 通知，短时间的写入合并为最新已提交版本', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'goeat-watch-'))
  const path = join(dir, 'app.db')
  const db = new Database(path)
  db.pragma('journal_mode = WAL')
  db.exec('create table clock(x integer); insert into clock values(0)')
  let reads = 0
  const subscribe = createChangeFeed(
    path,
    () => {
      reads++
      return {
        meals: db.prepare('SELECT x FROM clock').pluck().get() as number,
      }
    },
    10000,
  )
  const values: number[] = []
  const stop = subscribe((clock) => values.push(clock!.meals))
  const other = subscribe((clock) => values.push(clock!.meals))
  t.after(() => {
    stop()
    other()
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  await wait(50)
  db.exec(
    'update clock set x=1;update clock set x=2;begin;update clock set x=3;rollback',
  )
  for (let i = 0; i < 100 && !reads; i++) await wait(20)
  assert.deepEqual(values, [2, 2])
  assert.equal(reads, 1)
  stop()
  other()
  db.exec('update clock set x=4')
  await wait(80)
  assert.equal(reads, 1)
})
test('无文件通知时轮询兜底，取消最后一个订阅后停止读取', async () => {
  let reads = 0
  const subscribe = createChangeFeed(
    join(tmpdir(), 'goeat-no-watch', 'none.db'),
    () => ({ pantry: ++reads }),
    25,
  )
  const stop = subscribe(() => {})
  try {
    await wait(100)
    assert.ok(reads > 0)
  } finally {
    stop()
  }
  const last = reads
  await wait(75)
  assert.equal(reads, last)
})
