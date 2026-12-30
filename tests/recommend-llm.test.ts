import assert from 'node:assert/strict'
import test from 'node:test'
import { buildRecommendPrompt, type LlmRecInput } from '../lib/recommend/llm'

const input: LlmRecInput = {
  locale: 'zh',
  date: '2030-01-01',
  seasonLabel: '冬',
  mealType: 'lunch',
  slots: [
    { tag: '菜', count: 1 },
    { tag: '汤', count: 1 },
  ],
  dishes: [],
  recentNames: [],
  excludeIds: new Set(),
  pantry: [{ name: '番茄', expiresOn: '2030-01-01' }],
}

test('先移除过期、空库存再取前 60 项，保留当天到期与未标数量食材', () => {
  const { user } = buildRecommendPrompt({
    ...input,
    pantry: [
      ...Array(60).fill({ name: '土豆', quantity: 0 }),
      { name: '豆腐', expiresOn: '2029-12-31' },
      ...input.pantry,
    ],
  })
  assert.doesNotMatch(user, /土豆|豆腐/)
  assert.match(user, /番茄，保质期至 2030-01-01/)
})

test('大菜库按槽位轮询，优先库存命中，排除已选菜并去重', () => {
  const dishes = ['菜', '汤'].flatMap((tag) =>
    Array.from({ length: 200 }, (_, i) => ({
      id: tag + i,
      name: i === 199 ? '番茄' + tag : tag + i,
      tags: [tag],
    })),
  )
  const { idMap } = buildRecommendPrompt({
    ...input,
    dishes,
    excludeIds: new Set(['菜0']),
  })
  const ids = [...idMap.values()]
  assert.equal(ids.length, 160)
  assert.deepEqual(ids.slice(0, 2), ['菜199', '汤199'])
  assert.equal(ids.filter((id) => id.startsWith('汤')).length, 80)
  assert.ok(!ids.includes('菜0'))
  dishes[0].tags.push('汤')
  const overlap = buildRecommendPrompt({
    ...input,
    dishes: dishes.slice(0, 200),
  })
  assert.equal(new Set(overlap.idMap.values()).size, 160)
})
