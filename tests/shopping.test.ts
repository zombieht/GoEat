import assert from 'node:assert/strict'
import test from 'node:test'
import recipes from '../lib/catalog.json'
import {
  manualItem,
  purchaseHint,
  shoppingSection,
  stapleKey,
} from '../lib/shopping-rules'
import {
  canonicalIngredient,
  ingredients,
  isNonShoppingItem,
  shoppingList,
} from '../lib/shopping'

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
  for (const recipe of recipes) {
    const items = ingredients(recipe.instructions)
    if (recipe.category !== 'tips') assert.ok(items.length, recipe.name)
    for (const { name } of items)
      assert.doesNotMatch(
        name,
        /^(清水|热水|水|凉白开水?|温水或高汤|蒜臼|必须水油炒|不加水融化会很慢|将蒜瓣拍碎后去皮|将水分滤干|葱姜水|葱姜花椒水|蒜水|大匙来精准确定用料的量|一个鸡蛋的鸡蛋清)$|备用$|^拍散|^厨房用/,
        recipe.name,
      )
  }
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

function card(items: [string, number | null, string][]) {
  return {
    ...order,
    dishRecipeCard: {
      difficulty: null,
      servings: '',
      steps: [],
      ingredients: items.map(([name, amount, unit]) => ({
        name,
        amount,
        unit,
      })),
    },
  }
}

test('图文和文本都过滤烹饪用水，保留饮品和含水字的食材', () => {
  const water =
    '水 清水 清水（煮焦糖用） 热水 冷水 温水 冰水 凉水 开水 白开水 凉白开 凉白开水 温开水 饮用水 自来水 过滤水 纯净水 沸水 热水或冷水 温水或高汤'.split(
      ' ',
    )
  const food =
    '苏打水 气泡水 汤力水 矿泉水 椰子水 柠檬水 水淀粉 水浸金枪鱼罐头 冰粉籽 冰糖'.split(
      ' ',
    )
  const names = [...water, ...food]
  assert.ok(water.every(isNonShoppingItem))
  assert.deepEqual(
    ingredients('食材：' + names.join('、')).map((i) => i.name),
    food,
  )
  assert.deepEqual(
    shoppingList(
      [card(names.map((name) => [name, 1, '杯']))],
      [],
      today,
    ).rows.map((i) => i.name),
    food,
  )
})

test('两种菜谱按用途分别计量，糖合并后按常备品及库存判断', () => {
  const pudding = card([
    ['细砂糖（布丁液）', 30, 'g'],
    ['细砂糖(焦糖)', 40, 'g'],
  ])
  const text = {
    ...order,
    dishInstructions: '食材：细砂糖（布丁液）30g、细砂糖(焦糖)40g',
  }
  for (const dish of [pudding, text]) {
    const { rows } = shoppingList([dish], [], today)
    assert.deepEqual(
      rows.map((i) => [
        i.name,
        i.amount,
        i.unit,
        shoppingSection({ ...i, state: 'auto' }),
      ]),
      [['白糖', 70, '克', 'staples']],
    )
    const [short] = shoppingList(
      [dish],
      [{ ...potato, name: '白砂糖', unit: '克', quantity: 50 }],
      today,
    ).rows
    assert.equal(short.need, 20)
    assert.equal(shoppingSection({ ...short, state: 'auto' }), 'food')
  }
  assert.equal(pudding.dishRecipeCard.ingredients[0].name, '细砂糖（布丁液）')
})

test('整蛋与分蛋按整顿饭配对，鸡蛋和纯牛奶匹配库存', () => {
  const pudding = card([
    ['全蛋', 2, '个'],
    ['蛋黄', 1, '枚'],
    ['纯牛奶', 250, 'ml'],
  ])
  const stock = [
    { ...potato, name: '鸡蛋', unit: '颗', quantity: 2 },
    { ...potato, name: '牛奶', unit: '毫升', quantity: 250 },
  ]
  const { rows } = shoppingList([pudding], stock, today)
  assert.deepEqual(
    rows.map((i) => [i.name, i.amount, i.need, i.displayUnit]),
    [
      ['鸡蛋', 3, 1, '个'],
      ['牛奶', 250, 0, 'ml'],
    ],
  )
  const cake = {
    ...order,
    dishId: '2',
    dishName: '蛋糕',
    dishInstructions: '食材：鸡蛋黄 1 颗、蛋白 1 只、蛋清 60 克',
  }
  const mixed = shoppingList([pudding, cake], [], today).rows
  assert.equal(mixed[0].amount, 4)
  assert.deepEqual(mixed[0].sources, ['小炒', '蛋糕'])
  assert.equal(mixed[2].name, '蛋清')
  assert.equal(mixed[2].amount, 60)
  assert.equal(mixed[2].unit, '克')
  const split = shoppingList(
    [{ ...order, dishInstructions: '食材：蛋黄3个、蛋清3个' }],
    [],
    today,
  ).rows
  assert.deepEqual(
    split.map((i) => [i.name, i.amount]),
    [['鸡蛋', 3]],
  )
  const paired = shoppingList(
    [pudding, { ...cake, dishInstructions: '食材：蛋清 1 个' }],
    [],
    today,
  )
  assert.equal(paired.rows[0].amount, 3)
  const [unknown] = shoppingList(
    [
      card([
        ['鸡蛋清', null, '个'],
        ['鸡蛋', 2, '个'],
      ]),
    ],
    [],
    today,
  ).rows
  assert.equal(unknown.uncertain, true)
  assert.equal(unknown.amount, null)
})

test('只归一完整名称，保留其他蛋制品及葱姜蒜加工品', () => {
  const names =
    '皮蛋 咸鸭蛋 鹌鹑蛋 蛋黄酱 熟蛋黄 咸蛋黄 温泉蛋 蛋挞皮 蛋挞液 蛋白粉 蒜苗 蒜苔 蒜薹 蒜粉 蒜蓉酱 泡姜 姜粉 洋葱 红葱头 葱头'.split(
      ' ',
    )
  assert.deepEqual(
    shoppingList([card(names.map((n) => [n, 1, '个']))], [], today).rows.map(
      (i) => i.name,
    ),
    names,
  )
  assert.deepEqual(
    '蒜末 姜片 耗油 生抽酱油 香葱 菜油 海盐 全脂牛奶'
      .split(' ')
      .map(canonicalIngredient),
    ['大蒜', '生姜', '蚝油', '生抽', '小葱', '菜籽油', '盐', '牛奶'],
  )
  const staples =
    '冰糖 黄冰糖 红糖 黑糖 细砂糖 香醋 黑醋 玉米油 色拉油 鸡粉'.split(' ')
  assert.ok(
    shoppingList(
      [card(staples.map((n) => [n, 1, '克']))],
      [],
      today,
    ).rows.every((i) => i.staple),
  )
})

test('计件量词保留原方，跨菜混用时按基准单位汇总并扣减库存', () => {
  const first = {
    ...order,
    dishInstructions: '食材：白洋葱1颗、香菜1棵、小米辣3颗、鸡蛋1颗',
  }
  const second = {
    ...order,
    dishId: '2',
    dishInstructions: '食材：洋葱1个、香菜2根、小米椒2个、鸡蛋1只',
  }
  assert.deepEqual(
    shoppingList([first], [], today).rows.map((row) => row.displayUnit),
    ['颗', '棵', '颗', '颗'],
  )
  const stock = [
    { ...potato, name: '洋葱', quantity: 1, unit: '枚' },
    { ...potato, name: '香菜', quantity: 1, unit: '棵' },
  ]
  const { rows } = shoppingList([first, second], stock, today)
  assert.deepEqual(
    rows.map((row) => [row.name, row.displayAmount, row.displayUnit, row.need]),
    [
      ['洋葱', 2, '个', 1],
      ['香菜', 3, '根', 2],
      ['小米辣', 5, '个', 5],
      ['鸡蛋', 2, '个', 2],
    ],
  )
})

test('适量并入首条明确用量并提示核对，来源不随点菜顺序丢失', () => {
  const measured = { ...order, dishInstructions: '食材：大蒜3瓣、盐5克' }
  const unknown = {
    ...order,
    dishName: '凉拌菜',
    dishId: '2',
    dishInstructions: '食材：蒜适量、盐适量',
  }
  for (const dishes of [[measured, unknown], [unknown, measured]]) {
    const { rows } = shoppingList(dishes, [], today)
    assert.deepEqual(
      rows.map((row) => [row.name, row.amount, row.unit, row.uncertain]),
      [
        ['大蒜', 3, '瓣', true],
        ['盐', 5, '克', true],
      ],
    )
    for (const row of rows) assert.deepEqual(row.sources, ['小炒', '凉拌菜'])
  }
  const mixed = { ...measured, dishInstructions: '食材：大蒜3瓣、大蒜1头' }
  assert.deepEqual(
    shoppingList([unknown, mixed], [], today).rows
      .filter((row) => row.name === '大蒜')
      .map((row) => [row.amount, row.unit, row.uncertain]),
    [[13, '瓣', true]],
  )
})

test('过滤备菜步骤、厨具及自制泡水，按整蛋采购一个鸡蛋的鸡蛋清', () => {
  const dishInstructions =
    '食材：拍散备用、备用、拍散去仔备用、厨房用夹、大匙来精准确定用料的量、葱姜水、葱姜花椒水、蒜水、一个鸡蛋的鸡蛋清'
  const { rows } = shoppingList([{ ...order, dishInstructions }], [], today)
  assert.deepEqual(
    rows.map((row) => [row.name, row.amount, row.unit]),
    [['鸡蛋', 1, '个']],
  )
})

test('采购按同义词和统一单位抵扣市售库存', () => {
  const dishInstructions =
    '食材：番薯1lb、卷心菜2两、芫荽1棵、苞谷2pcs、生姜4片、香葱6根'
  const stock = [
    ['地瓜', 453.592, '克'],
    ['包菜', 100, 'g'],
    ['香菜', 1, '根'],
    ['玉米', 2, '颗'],
    ['姜', 1, '块'],
    ['小葱', 1, '把'],
  ] as const
  const { rows } = shoppingList(
    [{ ...order, dishInstructions }],
    stock.map(([name, quantity, unit]) => ({
      name,
      quantity,
      unit,
      expiresOn: null,
    })),
    today,
  )
  assert.deepEqual(
    rows.map((row) => row.need),
    [0, 0, 0, 0, 0, 0],
  )
})

test('菜谱卡的模糊用量合入明确用量，保留核对提示', () => {
  for (const unit of ['适量', '少许', '若干', 'a pinch', 'to taste']) {
    const card = {
      ...order,
      dishRecipeCard: {
        ingredients: [
          { name: '地瓜', amount: null, unit },
          { name: '红薯', amount: 2, unit: '个' },
        ],
        difficulty: null,
        servings: '',
        steps: [],
      },
    }
    const { rows } = shoppingList([card], [], today)
    assert.deepEqual(
      rows.map((r) => [r.name, r.amount, r.unit, r.uncertain]),
      [['红薯', 2, '个', true]],
    )
    assert.ok(!rows[0].trace)
  }
})

test('常备调料默认折叠，仍可按家庭设置取消', () => {
  const names =
    '淀粉 生粉 玉米淀粉 豆瓣酱 番茄酱 橄榄油 蒸鱼豉油 五香粉 花椒 八角 桂皮'.split(
      ' ',
    )
  const dishInstructions = '食材：' + names.map((n) => n + '1克').join('、')
  const { rows } = shoppingList([{ ...order, dishInstructions }], [], today)
  assert.equal(rows.length, names.length)
  assert.ok(rows.every((row) => row.staple))
  assert.equal(
    shoppingList(
      [{ ...order, dishInstructions }],
      [],
      today,
      new Map([[stapleKey('淀粉'), '0']]),
    ).rows[0].staple,
    false,
  )
})

test('明确数字未写单位时仍可与模糊用量合并', () => {
  const card = {
    ...order,
    dishRecipeCard: {
      ingredients: [
        { name: '红薯', amount: 2, unit: '' },
        { name: '地瓜', amount: null, unit: '若干' },
      ],
      difficulty: null,
      servings: '',
      steps: [],
    },
  }
  const { rows } = shoppingList([card], [], today)
  assert.deepEqual(
    rows.map((r) => [r.amount, r.uncertain]),
    [[2, true]],
  )
})
