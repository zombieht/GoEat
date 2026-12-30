import assert from 'node:assert/strict'
import test from 'node:test'
import { amountText } from '../lib/recipe/card'
import { cardSchema } from '../lib/recipe/card-schema'
import { parseLlmRecipeOutput } from '../lib/recipe/llm'
import { shoppingList } from '../lib/shopping'

const raw = {
  name: '红烧肉',
  difficulty: 3,
  servings: '2人份',
  ingredients: [
    { name: '猪五花肉', amount: '0.5', unit: '公斤' },
    { name: '盐', amount: null, unit: '少许' },
  ],
  steps: [{ title: '焯水', content: '冷水下锅。' }, '收汁。'],
}

test('图文清单优先读取数值，按一份原方计算并扣除同义库存', () => {
  const dishRecipeCard = parseLlmRecipeOutput(JSON.stringify(raw)).recipeCard
  const result = shoppingList(
    [
      {
        dishId: '1',
        dishName: raw.name,
        quantity: 2,
        dishRecipeCard,
        dishInstructions: '食材：火腿 500g',
      },
    ],
    [{ name: '五花肉', quantity: 1, unit: '斤', expiresOn: null }],
    '2026-01-01',
  )
  assert.equal(result.rows.length, 2)
  assert.equal(result.rows[0].amount, 500)
  assert.equal(result.rows[0].need, 0)
  assert.equal(result.rows[0].unit, '克')
  assert.equal(result.rows[0].displayUnit, '公斤')
  assert.equal(result.rows[0].displayAmount, 0.5)
  assert.equal(result.rows[1].need, null)
})

test('拒绝非正用量、空步骤、超长菜谱和超量食材', () => {
  const card = parseLlmRecipeOutput(JSON.stringify(raw)).recipeCard!
  for (const invalid of [
    { ingredients: [{ name: '盐', amount: -1 }] },
    { steps: [{ content: '  ' }] },
    { steps: Array(28).fill({ content: '煮'.repeat(1990) }) },
    { ingredients: Array(81).fill({ name: '盐' }) },
  ])
    assert.equal(cardSchema.safeParse({ ...card, ...invalid }).success, false)
})

test('模型给出范围和适量时保留原文，不把范围识别为精确值', () => {
  const { recipeCard } = parseLlmRecipeOutput(
    JSON.stringify({
      ...raw,
      tags: null,
      instructions: [],
      ingredients: [
        { name: '豆腐', amount: '200-300', unit: '克' },
        { name: '盐', amount: '适量' },
      ],
    }),
  )
  assert.equal(amountText(recipeCard!.ingredients[0], 2), '200-300克')
  assert.equal(amountText(recipeCard!.ingredients[1], 2), '适量')
})

test('仅识别允许无菜名的原料表，拒绝补全和空白结果', () => {
  const strict = { mode: 'image', complete: false } as const
  const source = { ingredients: [{ name: '土豆', amount: 2, unit: '个' }] }
  const draft = parseLlmRecipeOutput(JSON.stringify(source), strict)
  assert.equal(draft.name, '')
  assert.equal(draft.recipeCard, null)
  assert.equal(draft.instructions, '土豆 2 个')
  assert.throws(() => parseLlmRecipeOutput('{}', strict))
  assert.throws(() =>
    parseLlmRecipeOutput(
      JSON.stringify({ ...raw, additions: ['估计用量'] }),
      strict,
    ),
  )
})

test('图片补全可省略推测清单，生成菜谱需要完整的图文结构', () => {
  const request = { mode: 'image', complete: true } as const
  assert.deepEqual(
    parseLlmRecipeOutput(JSON.stringify(raw), request).additions,
    [],
  )
  const draft = parseLlmRecipeOutput(
    JSON.stringify({ ...raw, additions: ['估计用量'] }),
    request,
  )
  assert.deepEqual(draft.additions, ['估计用量'])
  for (const change of [
    { name: '' },
    { steps: [] },
    { ingredients: [] },
    { difficulty: 8 },
  ]) {
    assert.throws(() =>
      parseLlmRecipeOutput(JSON.stringify({ ...raw, ...change })),
    )
  }
})
