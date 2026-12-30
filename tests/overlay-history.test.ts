import assert from 'node:assert/strict'
import test from 'node:test'
import { createOverlayHistory } from '../lib/client/overlay-history'

function fixture() {
  const location = { href: '/dishes' }
  const base = { __NA: true, tree: { page: 'dishes' }, custom: 'keep' }
  type State = Partial<typeof base> & { __goeatOverlay?: number }
  const records: State[] = [base]
  const frames: Array<() => void> = []
  const moves: number[] = []
  let pop: (() => void) | undefined
  function back(steps = 1) {
    assert.ok(records.length > steps)
    records.splice(-steps)
    pop?.()
  }
  const history = {
    get state() {
      return records.at(-1)!
    },
    pushState(state: State, _: string, url: string) {
      assert.equal(url, location.href)
      records.push(state)
    },
    replaceState(state: State, _: string, url: string) {
      assert.equal(url, location.href)
      records[records.length - 1] = state
    },
    go(delta: number) {
      assert.ok(delta < 0)
      moves.push(delta)
      queueMicrotask(() => back(-delta))
    },
  }
  const push = createOverlayHistory({
    history,
    location,
    addEventListener(type, listener) {
      assert.equal(type, 'popstate')
      assert.equal(pop, undefined)
      pop = listener
    },
    requestAnimationFrame(callback) {
      frames.push(callback)
    },
  })
  function frame() {
    for (const callback of frames.splice(0)) callback()
  }
  return { push, back, frame, base, history, location, records, moves }
}

test('单层返回保留 Next 路由状态，卸载不会重复回退', async () => {
  const { push, base, history, moves, back, frame } = fixture()
  const close = push(() => close())
  assert.deepEqual(history.state, { ...base, __goeatOverlay: 1 })
  assert.equal(history.state.tree, base.tree)
  back()
  frame()
  await Promise.resolve()
  assert.equal(history.state, base)
  assert.deepEqual(moves, [])
})

test('按目标记录从顶层依次关闭，可一次跨过多层', () => {
  const { push, back, frame, records } = fixture()
  const order: number[] = []
  for (const id of [1, 2, 3]) {
    const close = push(() => {
      order.push(id)
      close()
    })
  }
  back()
  frame()
  assert.deepEqual(order, [3])
  assert.equal(records.length, 3)
  back(2)
  frame()
  assert.deepEqual(order, [3, 2, 1])
  assert.equal(records.length, 1)
})

test('StrictMode 卸载重挂或原位切换只替换当前记录', async () => {
  const { push, back, frame, records, moves, history } = fixture()
  push(() => assert.fail())()
  const close = push(() => close())
  await Promise.resolve()
  assert.equal(records.length, 2)
  assert.equal(history.state.__goeatOverlay, 2)
  assert.deepEqual(moves, [])
  back()
  frame()
  assert.equal(records.length, 1)
})

for (const parentFirst of [true, false]) {
  test(`同时关闭父子层只发起一次回退，先关闭${parentFirst ? '父' : '子'}层`, async () => {
    const { push, moves, history } = fixture()
    push(() => assert.fail())
    const parent = push(() => assert.fail())
    const child = push(() => assert.fail())
    if (parentFirst) parent()
    child()
    if (!parentFirst) parent()
    await Promise.resolve()
    await Promise.resolve()
    assert.deepEqual(moves, [-2])
    assert.equal(history.state.__goeatOverlay, 1)
  })
}

test('两层关闭后立即打开新层，复用一条记录并清理另一条', async () => {
  const { push, moves, records, back, frame } = fixture()
  const parent = push(() => assert.fail())
  const child = push(() => assert.fail())
  child()
  parent()
  const close = push(() => close())
  await Promise.resolve()
  await Promise.resolve()
  assert.deepEqual(moves, [-1])
  assert.equal(records.length, 2)
  back()
  frame()
  assert.equal(records.length, 1)
})

test('异步 go 尚未完成时打开弹窗，不会被自身回退关闭', async () => {
  const { push, back, frame, records } = fixture()
  push(() => assert.fail())()
  await Promise.resolve()
  const close = push(() => close())
  await Promise.resolve()
  assert.equal(records.length, 2)
  back()
  frame()
  assert.equal(records.length, 1)
})

test('路由变化、同址 token 丢失或微任务前发生导航均不回退', async () => {
  for (const mode of ['url', 'token', 'late']) {
    const { push, location, records, moves } = fixture()
    const close = push(() => assert.fail())
    if (mode === 'late') close()
    if (mode === 'token') records.push({ __NA: true })
    else location.href = '/meals'
    if (mode !== 'late') close()
    await Promise.resolve()
    assert.deepEqual(moves, [])
  }
})

test('忙碌时拒绝关闭自动补栈，允许关闭后不再补栈', () => {
  const { push, back, frame, records } = fixture()
  let attempts = 0
  const close = push(() => {
    if (++attempts === 2) close()
  })
  back()
  frame()
  assert.equal(records.length, 2)
  back()
  frame()
  assert.equal(attempts, 2)
  assert.equal(records.length, 1)
})

test('拒绝关闭后若已导航，下一帧不再补栈', () => {
  const { push, back, frame, records, location } = fixture()
  push(() => {
    location.href = '/meals'
  })
  back()
  frame()
  assert.equal(records.length, 1)
})

test('草稿确认框始终位于表单之上，取消后再次返回仍会确认', () => {
  const { push, back, frame, records } = fixture()
  let attempts = 0
  push(() => {
    attempts++
    const cancel = push(() => cancel())
  })
  back()
  frame()
  assert.equal(records.length, 3)
  back()
  frame()
  assert.equal(records.length, 2)
  back()
  frame()
  assert.equal(attempts, 2)
  assert.equal(records.length, 3)
})

test('路由请求已发起但地址栏尚未更新时不回退', async () => {
  const { push, moves } = fixture()
  let navigating = false
  const close = push(
    () => assert.fail(),
    () => navigating,
  )
  close()
  navigating = true
  await Promise.resolve()
  assert.deepEqual(moves, [])
})

test('子层正在回退时关闭父层，异步返回后继续清理', async () => {
  const { push, moves, records } = fixture()
  const parent = push(() => assert.fail())
  const child = push(() => assert.fail())
  child()
  await Promise.resolve()
  parent()
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(moves, [-1, -1])
  assert.equal(records.length, 1)
})

test('回收前切换路由并打开新弹窗，不回退新页面', async () => {
  const { push, moves, location, records, history } = fixture()
  push(() => assert.fail())()
  location.href = '/meals'
  records.push({ __NA: true })
  push(() => assert.fail())
  await Promise.resolve()
  assert.deepEqual(moves, [])
  assert.equal(history.state.__goeatOverlay, 2)
})
