import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { LlmHttpError, type LlmJsonRequestOptions } from '../lib/llm/http'
import { parsePantryVisionOutput } from '../lib/pantry-vision'
import { parseLlmRecipeOutput } from '../lib/recipe/llm'

export { LlmHttpError }
const budgets: number[] = []
let now = 0
export async function requestLlmJson(_: URL, options: LlmJsonRequestOptions) {
  budgets.push(options.timeoutMs)
  now += 3000
  throw new LlmHttpError('LLM_REQUEST_FAILED', 400, 'unsupported max_tokens')
}

test('新旧参数和 JSON 模式降级共享截止时间，预算不足时不再请求', async (t) => {
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'server-only')
        return next('next/dist/compiled/server-only/empty.js', context)
      if (
        specifier === './http' &&
        context.parentURL?.endsWith('/llm/client.ts')
      )
        return { shortCircuit: true, url: import.meta.url }
      return next(specifier, context)
    },
  })
  t.after(() => hooks.deregister())
  const { chatJson } = await import('../lib/llm/client')
  t.mock.method(Date, 'now', () => now)
  await assert.rejects(
    chatJson(
      {
        provider: 'openai',
        baseUrl: 'https://example.invalid',
        enabled: true,
        apiKey: '',
        model: 'legacy',
        allowPrivateNetwork: false,
      },
      {
        system: '',
        user: '',
        maxTokens: 500,
        timeoutMs: 10000,
        jsonMode: true,
      },
    ),
    /LLM_TIMEOUT/,
  )
  assert.deepEqual(budgets, [10000, 7000, 4000])
})

test('模型的分数、约数和模糊词保留用量语义，裁剪超长字段', () => {
  const long = '菜'.repeat(250)
  const draft = parseLlmRecipeOutput(
    JSON.stringify({
      name: long,
      description: long,
      tags: Array.from({ length: 9 }, (_, i) => i + long),
      ingredients: ['1/2', '半', '约200', '少许', 'a pinch', '适量'].map(
        (amount) => ({ name: long, amount, unit: '克' }),
      ),
      steps: [{ title: long, content: '拌匀' }],
    }),
    { mode: 'image', complete: true },
  )
  assert.equal(draft.name.length, 30)
  assert.equal(draft.description.length, 200)
  assert.equal(draft.tags.length, 6)
  assert.ok(draft.tags.every((tag) => tag.length === 20))
  assert.deepEqual(draft.additions, [])
  const card = draft.recipeCard!
  assert.equal(card.steps[0].title.length, 20)
  assert.equal(card.ingredients[0].name.length, 40)
  assert.deepEqual(
    card.ingredients.map((i) => [i.amount, i.unit]),
    [
      [0.5, '克'],
      [0.5, '克'],
      [200, '克'],
      [null, '少许'],
      [null, 'a pinch'],
      [null, '适量'],
    ],
  )
})

test('识别到非法日期时按保质期回退，无保质期仍保留食材', () => {
  const rows = parsePantryVisionOutput(
    JSON.stringify([
      { name: '苹果', expiresOn: '2026-02-30', shelfLifeDays: 3 },
      { name: '梨', expiresOn: '3天' },
      { name: '鱼', expiresOn: '2026-02-28', shelfLifeDays: 8 },
    ]),
    '2026-02-26',
  )
  assert.deepEqual(
    rows.map((row) => row.expiresOn),
    ['2026-03-01', null, '2026-02-28'],
  )
})
