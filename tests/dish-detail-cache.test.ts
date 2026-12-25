import assert from 'node:assert/strict'
import test from 'node:test'
import { createDishDetailCache } from '../lib/dish-detail-cache'
import type { Dish } from '../lib/db/schema'

function fakeDish(id: string, name = id): Dish {
  return {
    id,
    name,
    description: null,
    instructions: null,
    recipeCard: null,
    imagePath: null,
    tags: [],
    status: 'active',
    createdBy: null,
    createdAt: 0,
  }
}

test('菜谱详情缓存按 LRU 淘汰，命中项保留', () => {
  const cache = createDishDetailCache(2)
  cache.set('a', 'v1', fakeDish('a'))
  cache.set('b', 'v1', fakeDish('b'))
  // 访问 a 使其成为最近使用，插入 c 应淘汰 b
  assert.equal(cache.get('a', 'v1')?.id, 'a')
  cache.set('c', 'v1', fakeDish('c'))
  assert.equal(cache.get('a', 'v1')?.id, 'a')
  assert.equal(cache.get('b', 'v1'), undefined)
  assert.equal(cache.get('c', 'v1')?.id, 'c')
})

test('菜品版本变更后自动失效旧缓存，且丢弃过期在途响应', async () => {
  const cache = createDishDetailCache(5)
  cache.set('a', 'v1', fakeDish('a', '旧版本'))
  assert.equal(cache.get('a', 'v2'), undefined)

  let resolveStale!: (dish: Dish) => void
  const staleReq = cache.load(
    'b',
    'v2',
    () =>
      new Promise<Dish>((resolve) => {
        resolveStale = resolve
      }),
  )
  // 请求在途时版本推进到 v3
  assert.equal(cache.get('b', 'v3'), undefined)
  resolveStale(fakeDish('b', '过期的 v2'))
  await staleReq
  // 过期响应不应写入 v3 缓存
  assert.equal(cache.get('b', 'v3'), undefined)
})

test('同一菜品的并发请求合并为一次拉取', async () => {
  const cache = createDishDetailCache(5)
  let fetchCount = 0
  const fetcher = async () => {
    fetchCount++
    await new Promise((r) => setTimeout(r, 15))
    return fakeDish('d1', '番茄炒蛋')
  }
  const [first, second] = await Promise.all([
    cache.load('d1', 'v1', fetcher),
    cache.load('d1', 'v1', fetcher),
  ])
  assert.equal(fetchCount, 1)
  assert.equal(first.name, '番茄炒蛋')
  assert.equal(second.name, '番茄炒蛋')
  // 再次 load 直接命中缓存
  await cache.load('d1', 'v1', fetcher)
  assert.equal(fetchCount, 1)
})

test('手动清空后，同版本的在途响应不能重新填充缓存', async () => {
  const cache = createDishDetailCache()
  const stale = cache.load('a', 'v1', async () => fakeDish('a'))
  cache.clear()
  await stale
  assert.equal(cache.get('a', 'v1'), undefined)
})

test('版本回到原值后，迟到的旧响应不能覆盖新请求的结果', async () => {
  const cache = createDishDetailCache()
  let resolveOld!: (dish: Dish) => void
  const stale = cache.load(
    'a',
    'v1',
    () =>
      new Promise<Dish>((resolve) => {
        resolveOld = resolve
      }),
  )
  cache.get('a', 'v2')
  await cache.load('a', 'v1', async () => fakeDish('a', '新'))
  resolveOld(fakeDish('a', '旧'))
  await stale
  assert.equal(cache.get('a', 'v1')?.name, '新')
})
