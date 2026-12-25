import assert from 'node:assert/strict'
import test from 'node:test'
import { createFavoriteChanges, resolveFavorites } from '../lib/favorite-changes'

test('收藏变更覆盖旧预取结果，保留较新的服务器快照', () => {
  const store = createFavoriteChanges()
  const initial = store.snapshot()
  store.record('a', true, 30)
  store.record('b', false, 40)
  store.record('a', false, 20)
  assert.equal(initial.size, 0)
  assert.deepEqual([...resolveFavorites(['b'], 10, store.snapshot())], ['a'])
  assert.deepEqual([...resolveFavorites(['b'], 50, store.snapshot())], ['b'])
})

test('收藏只通知当前账号仍在订阅的页面', () => {
  const store = createFavoriteChanges()
  let calls = 0
  const unsubscribe = store.subscribe(() => calls++)
  store.record('a', true, 10)
  unsubscribe()
  store.record('a', false, 20)
  assert.equal(calls, 1)
  assert.equal(createFavoriteChanges().snapshot().size, 0)
})

test('按菜品 ID 定向订阅只通知目标菜品，不唤醒其他菜品监听器', () => {
  const store = createFavoriteChanges()
  let aCalls = 0
  let bCalls = 0
  const unsubA = store.subscribeId('a', () => aCalls++)
  const unsubB = store.subscribeId('b', () => bCalls++)

  store.record('a', true, 10)
  assert.equal(aCalls, 1)
  assert.equal(bCalls, 0)
  assert.equal(store.isSaved('a', false, 5), true)
  assert.equal(store.isSaved('a', false, 20), false)
  assert.equal(store.isSaved('b', true, 5), true)

  unsubA()
  unsubB()
  store.record('a', false, 30)
  assert.equal(aCalls, 1)
  assert.equal(bCalls, 0)
})
