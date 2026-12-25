import assert from 'node:assert/strict'
import test from 'node:test'
import recipes from '../lib/catalog.json'
import {
  manualItem,
  purchaseHint,
  shoppingSection,
  stapleKey,
} from '../lib/shopping-rules'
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

test('中文数量按完整数字解析，保留半斤原单位，食材名称中的数字保留', () => {
  assert.deepEqual(
    ingredients(
      '食材：鸡蛋十二个、大蒜二十瓣、生姜半块、牛肉 半斤、豆腐两块、十三香 3 克',
    ),
    [
      { name: '鸡蛋', amount: 12, unit: '个' },
      { name: '大蒜', amount: 20, unit: '瓣' },
      { name: '生姜', amount: 0.5, unit: '块' },
      { name: '牛肉', amount: 0.5, unit: '斤' },
      { name: '豆腐', amount: 2, unit: '块' },
      { name: '十三香', amount: 3, unit: '克' },
    ],
  )
})

test('内置菜谱保留火锅食材，排除厨具和采购备注', () => {
  function items(name: string) {
    return ingredients(
      recipes.find((recipe) => recipe.name === name)!.instructions,
    )
  }
  assert.ok(items('烤鱼').some((item) => item.name === '火锅底料'))
  assert.ok(items('韩式拌饭').some((item) => item.name === '火锅牛肉卷'))
  assert.ok(!items('清蒸生蚝').some((item) => item.name === '刷子'))
  assert.deepEqual(
    items('蒸花卷').map((item) => item.name),
    ['冷冻花卷'],
  )
  const noodles = items('麻辣减脂荞麦面')
  assert.ok(!noodles.some((item) => item.name.startsWith('>')))
  assert.deepEqual(
    noodles.filter((item) => item.name === '火锅底料'),
    [{ name: '火锅底料', amount: 25, unit: 'g' }],
  )
})

test('保留食材原单位，混用单位时按共同单位展示，库存按精确用量扣减', () => {
  const result = shoppingList(
    [
      {
        ...order,
        dishInstructions:
          '食材：五花肉 500 克、牛奶 200 毫升、面粉 0.5 千克、牛肉半斤、土豆 100g',
      },
      { ...order, dishId: '2', dishInstructions: '食材：土豆 0.2kg' },
    ],
    [{ ...potato, name: '面粉', quantity: 125, unit: '克' }],
    today,
  )
  assert.deepEqual(
    result.rows.map((row) => [row.displayNeed, row.displayUnit]),
    [
      [500, '克'],
      [200, '毫升'],
      [0.375, '千克'],
      [0.5, '斤'],
      [300, '克'],
    ],
  )
  assert.equal(result.rows[3].amount, 250)
  assert.equal(purchaseHint('五花肉', 500, '克', true), '')
})

test('大蒜合并后按剩余瓣数给购买参考，葱姜保留精确需求', () => {
  const meals = [
    { ...order, dishInstructions: '食材：蒜 5 瓣、生姜 8 片、小葱 6 根' },
    { ...order, dishId: '2', dishInstructions: '食材：大蒜 15 瓣' },
  ]
  const { rows } = shoppingList(meals, [], today)
  assert.deepEqual(
    rows.map((i) => purchaseHint(i.name, i.need, i.unit, true)),
    ['约 2 头', '约 1 小块', '约 1 小把'],
  )
  assert.deepEqual(
    rows.map((i) => i.displayNeed),
    [20, 8, 6],
  )
  const garlic = shoppingList(
    meals,
    [{ ...potato, name: '蒜头', quantity: 1, unit: '头' }],
    today,
  ).rows[0]
  assert.equal(garlic.need, 10)
  assert.equal(garlic.uncertain, true)
  assert.equal(
    purchaseHint(garlic.name, garlic.need, garlic.unit, true),
    '约 1 头',
  )
  assert.equal(shoppingSection({ ...garlic, state: 'auto' }), 'aromatics')
})

test('常备品无库存记录时折叠，过期、用完或数量不足时列入待购', () => {
  const meals = [
    {
      ...order,
      dishInstructions:
        '食材：食盐 10 克、生抽适量、火锅底料 25 克、咖喱块 1 块',
    },
  ]
  const section = (
    stock: (typeof potato)[],
    prefs = new Map<string, string>(),
  ) =>
    shoppingList(meals, stock, today, prefs).rows.map((row) =>
      shoppingSection({ ...row, state: 'auto' }),
    )
  assert.deepEqual(section([]), ['staples', 'staples', 'food', 'food'])
  const salt = { ...potato, name: '盐', unit: '克', quantity: 12 }
  assert.equal(section([salt])[0], 'stocked')
  assert.equal(section([{ ...salt, quantity: 5 }])[0], 'food')
  assert.equal(section([{ ...salt, expiresOn: '2026-12-23' }])[0], 'food')
  assert.equal(section([{ ...salt, name: '生抽', quantity: 0 }])[1], 'food')
  assert.deepEqual(
    section(
      [],
      new Map([
        [stapleKey('盐'), '0'],
        [stapleKey('咖喱块'), '1'],
      ]),
    ),
    ['food', 'staples', 'food', 'staples'],
  )
  const row = shoppingList(meals, [], today).rows[0]
  assert.equal(shoppingSection({ ...row, state: 'open' }), 'food')
  assert.equal(shoppingSection({ ...row, state: 'checked' }), 'food')
  assert.equal(shoppingSection({ ...row, state: 'hidden' }), 'hidden')
  assert.equal(
    shoppingSection(manualItem('manual:test', '盐', 'open')),
    'manual',
  )
})
