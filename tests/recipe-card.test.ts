import assert from 'node:assert/strict'
import test from 'node:test'
import { amountText, recipeText } from '../lib/recipe/card'
import { cardSchema } from '../lib/recipe/card-schema'
import { buildRecipeUserPrompt, parseLlmRecipeOutput } from '../lib/recipe/llm'
import {
  organizeRecipeDraftWithLlm,
  parseRecipeJsonLd,
} from '../lib/recipe/parse'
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

test('从网页原料到模型图文草稿，保留真实封面和可读纯文本', async () => {
  const page = parseRecipeJsonLd({
    '@type': 'Recipe',
    name: raw.name,
    recipeIngredient: ['猪五花肉 0.5公斤'],
    recipeYield: '2人份',
    image: 'https://example.com/dish.jpg',
  })!
  const prompt = buildRecipeUserPrompt({
    pageUrl: 'https://example.com/',
    visibleText: '',
    structuredDraft: page,
  })
  assert.match(prompt, /猪五花肉 0.5公斤/)
  assert.match(prompt, /2人份/)
  const result = await organizeRecipeDraftWithLlm(page, true, async () =>
    parseLlmRecipeOutput(JSON.stringify(raw)),
  )
  assert.equal(result.llmWarning, false)
  const card = result.draft.recipeCard!
  assert.equal(result.draft.imageUrl, page.imageUrl)
  assert.equal(result.draft.instructions, recipeText(card))
  assert.match(result.draft.instructions, /1. 焯水：冷水下锅。/)
  assert.equal(amountText(card.ingredients[0], 1.5), '0.75公斤')
  assert.equal(amountText(card.ingredients[1], 3), '少许')
  assert.equal(card.ingredients[0].amount, 0.5)
})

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

test('模型缺少可靠信息时保留文字，不猜份量或难度', () => {
  const draft = parseLlmRecipeOutput(
    JSON.stringify({
      ingredients: [{ name: '姜' }],
      instructions: ['切片'],
    }),
  )
  assert.equal(draft.recipeCard?.difficulty, null)
  assert.equal(draft.recipeCard?.servings, '')
  assert.equal(draft.recipeCard?.ingredients[0].amount, null)
  const invalid = parseLlmRecipeOutput(
    JSON.stringify({ ...raw, difficulty: 9 }),
  )
  assert.equal(invalid.recipeCard, undefined)
  assert.match(invalid.instructions, /冷水下锅/)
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
