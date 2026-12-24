import assert from 'node:assert/strict'
import test from 'node:test'
import recipes from '../lib/catalog.json'
import { ingredients, shoppingList } from '../lib/shopping'

const today = '2026-12-24'
const order = {
  dishId: '1',
  dishName: '小炒',
  dishInstructions: '食材：土豆 200g，姜 2 片，盐适量\n步骤：加热 5 分钟',
  quantity: 2,
}
const potato = { name: '马铃薯', quantity: 0.5, unit: '斤', expiresOn: today }

test('多人点同一道菜只算一份，忽略旧订单的多份数量，跨菜谱换算库存，不重复扣减', () => {
  const { rows } = shoppingList(
    [
      order,
      order,
      {
        ...order,
        dishId: '2',
        dishName: '土豆泥',
        dishInstructions: '用料：土豆 0.1kg',
      },
    ],
    [potato, { ...potato, quantity: 1, expiresOn: '2026-12-23' }],
    today,
  )
  assert.equal(rows.length, 3)
  assert.equal(rows[0].amount, 300)
  assert.equal(rows[0].need, 50)
  assert.equal(rows[0].unit, '克')
  assert.equal(rows[1].need, 2)
  assert.equal(rows[2].need, null)
  assert.equal(order.quantity, 2)
})
test('库存充足、单位不符和没有用量分开处理，需求改变后重新确认', () => {
  const { rows } = shoppingList(
    [order],
    [
      { ...potato, quantity: 2 },
      { ...potato, name: '生姜', unit: '个' },
    ],
    today,
  )
  assert.equal(rows[0].need, 0)
  assert.equal(rows[1].need, 2)
  assert.equal(rows[1].uncertain, true)
  assert.equal(rows[2].uncertain, true)
  assert.notEqual(
    rows[1].key,
    shoppingList([order, { ...order, dishId: '2' }], [], today).rows[1].key,
  )
})
test('只解析食材，排除工具、可选项、操作步骤和区间猜测', () => {
  const list = ingredients(
    '必备原料和工具\n• 铁锅\n• 大蒜 3-4 瓣\n• 葱（可选）\n• 200ml 牛奶\n操作\n• 加盐 3 克',
  )
  assert.deepEqual(
    list.map((i) => [i.name, i.amount]),
    [
      ['大蒜', null],
      ['牛奶', 200],
    ],
  )
  assert.deepEqual(
    shoppingList([{ ...order, dishInstructions: null }], [], today).missing,
    ['小炒'],
  )
})
test('内置菜品均能提取原料，单份西红柿炒鸡蛋按原菜谱向上取整', () => {
  for (const r of recipes.filter((r) => r.category !== 'tips'))
    assert.ok(ingredients(r.instructions).length, r.name)
  const recipe = recipes.find((r) => r.name === '西红柿炒鸡蛋')!
  const { rows } = shoppingList(
    [{ ...order, quantity: 1, dishInstructions: recipe.instructions }],
    [],
    today,
  )
  assert.equal(rows.find((i) => i.name === '鸡蛋')?.need, 2)
})
