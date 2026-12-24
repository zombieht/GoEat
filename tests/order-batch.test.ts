import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createOrderBatch,
  MAX_BATCH,
  newerOrders,
  validChanges,
  type QuantityChange,
} from '../lib/order-batch'

test('连点按菜品合并，取消点菜的零份也要提交', async () => {
  const calls: QuantityChange[][] = []
  const batch = createOrderBatch(async (items) => {
    calls.push(items)
  })
  for (let i = 1; i <= 4; i++) batch.set('a', i)
  batch.set('b', 1)
  batch.set('b', 0)
  assert.equal(calls.length, 0)
  await batch.flush()
  await batch.flush()
  assert.deepEqual(calls, [
    [
      { dishId: 'a', quantity: 4 },
      { dishId: 'b', quantity: 0 },
    ],
  ])
})

test('请求在途时继续点菜，串行发送最后份数，不覆盖新选择', async () => {
  let release!: () => void
  const first = new Promise<void>((resolve) => {
    release = resolve
  })
  const calls: QuantityChange[][] = []
  const batch = createOrderBatch(async (items) => {
    calls.push(items)
    if (calls.length === 1) await first
  })
  batch.set('a', 1)
  const done = batch.flush()
  batch.set('a', 2)
  batch.set('a', 3, true)
  assert.ok(batch.has('a'))
  assert.equal(calls.length, 1)
  release()
  await done
  assert.deepEqual(calls, [
    [{ dishId: 'a', quantity: 1 }],
    [{ dishId: 'a', quantity: 3 }],
  ])
  assert.ok(!batch.has('a'))
})

test('订单批次校验拒绝非法份数、空菜名和过大的批次', () => {
  const item = { dishId: 'dish', quantity: 99 }
  assert.ok(validChanges([item]))
  for (const value of [
    null,
    [],
    [null],
    [{ ...item, dishId: '' }],
    Array(MAX_BATCH + 1).fill(item),
  ]) {
    assert.equal(validChanges(value), false)
  }
  for (const quantity of [1.5, -1, 100, NaN, '2', true, null]) {
    assert.equal(validChanges([{ ...item, quantity }]), false)
  }
})

test('迟到的响应和不同饭局状态的结果不能覆盖当前菜单', () => {
  const current = { context: 'ordering', version: '10.2.3.4' }
  const next = { ...current, version: '11.2.3.4' }
  assert.equal(newerOrders(current, next), next)
  assert.equal(
    newerOrders(current, { ...current, version: '9.2.3.4' }),
    current,
  )
  assert.equal(newerOrders(current, { ...next, context: 'cooking' }), current)
  assert.equal(newerOrders(current, null), current)
})

test('截止前等待正在提交的批次，保存失败时返回失败', async () => {
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  const batch = createOrderBatch(async () => {
    await wait
    return false
  })
  batch.set('a', 1, true)
  const closing = batch.flush()
  release()
  assert.equal(await closing, false)
  assert.equal(await batch.flush(), true)
})
