import assert from 'node:assert/strict'
import test from 'node:test'
import { canRemoveDishForAll, groupOrders } from '../lib/order-groups'
import { shoppingList } from '../lib/shopping'

test('多人同点一道菜只采购一次，最后一位取消后才移除', () => {
  const dish = {
    dishId: 'd',
    dishName: '土豆泥',
    dishInstructions: '食材：土豆 200g',
    quantity: 1,
  }
  const orders = [
    { ...dish, userId: 'a', userName: '小李' },
    { ...dish, userId: 'b', userName: '小王' },
  ]
  const list = () => shoppingList(orders, [], '2026-12-24').rows
  const groups = groupOrders(orders)
  assert.equal(groups.length, 1)
  assert.deepEqual(groups[0].people.map((p) => p.userName), ['小李', '小王'])
  const initial = list()
  assert.equal(initial[0].need, 200)

  orders.shift()
  assert.deepEqual(groupOrders(orders)[0].people, [{ userId: 'b', userName: '小王' }])
  assert.deepEqual(list(), initial)

  orders.shift()
  assert.deepEqual(groupOrders(orders), [])
  assert.deepEqual(list(), [])
})

test('只有管理员或当前掌勺人能删除整道菜，创建者没有额外权限', () => {
  const creator = { id: 'a', isAdmin: false }
  assert.equal(canRemoveDishForAll(creator, null), false)
  assert.equal(canRemoveDishForAll(creator, 'b'), false)
  assert.equal(canRemoveDishForAll(creator, 'a'), true)
  assert.equal(canRemoveDishForAll({ ...creator, isAdmin: true }, 'b'), true)
})
