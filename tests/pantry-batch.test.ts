import assert from 'node:assert/strict'
import test from 'node:test'
import {
  adjustQuantities,
  createPantryBatch,
  validAdjustments,
  type Adjustment,
} from '../lib/pantry-batch'

test('库存按点击顺序处理上下限和小数，每种食材只读取一次', () => {
  const seen: string[] = []
  const result = adjustQuantities(
    [
      { id: 'egg', delta: -1 },
      { id: 'rice', delta: 1 },
      { id: 'egg', delta: 1 },
      { id: 'rice', delta: -1 },
      { id: 'oil', delta: -1 },
    ],
    (id) => {
      seen.push(id)
      return id === 'egg' ? 0.5 : id === 'rice' ? 99_999 : 1.1
    },
  )
  assert.deepEqual(seen, ['egg', 'rice', 'oil'])
  assert.deepEqual(
    [...result],
    [
      ['egg', 1],
      ['rice', 99_998],
      ['oil', 0.1],
    ],
  )
})

test('库存批次校验拒绝空批、非法步长和超大请求', () => {
  const change = { id: 'a', delta: 1 }
  assert.ok(validAdjustments(Array(50).fill(change)))
  for (const value of [
    null,
    [],
    [null],
    [{ id: '', delta: 1 }],
    [{ id: 'a', delta: 2 }],
    Array(51).fill(change),
  ]) {
    assert.equal(validAdjustments(value), false)
  }
})

test('库存连点只发一批，在途的新操作按顺序分批提交', async () => {
  const sent: Adjustment[][] = []
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const batch = createPantryBatch(async (changes) => {
    sent.push(changes)
    await gate
  })
  for (let i = 0; i < 10; i++) batch.push({ id: 'a', delta: 1 })
  const done = batch.flush()
  for (let i = 0; i < 51; i++) batch.push({ id: 'b', delta: -1 })
  assert.equal(sent.length, 1)
  release()
  await done
  assert.deepEqual(
    sent.map((changes) => changes.length),
    [10, 50, 1],
  )
})
