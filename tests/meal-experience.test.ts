import assert from 'node:assert/strict'
import test from 'node:test'
import { homeMealAction, reopenDeadline } from '../lib/meal-experience'

const meal = {
  status: 'ordering' as const,
  cookId: null,
  orderDeadline: 2000,
  diningTime: 4000,
}

test('首页根据点菜记录、认领情况和截止时刻选择操作', () => {
  assert.equal(homeMealAction(meal, 'u', 0, 1000), 'order')
  assert.equal(homeMealAction(meal, 'u', 0, 1100), 'urgent')
  assert.equal(homeMealAction(meal, 'u', 1, 1100), 'menu')
  assert.equal(homeMealAction(meal, 'u', 1, 2000), null)
  assert.equal(homeMealAction({ ...meal, cookId: 'u' }, 'u', 0, 1000), 'cook')
  assert.equal(
    homeMealAction({ ...meal, status: 'done', cookId: 'u' }, 'u', 0, 1000),
    null,
  )
})

test('可提前恢复，过期后补开不超过十五分钟，也不超过开饭时间', () => {
  const cooking = { ...meal, status: 'cooking' as const }
  assert.equal(reopenDeadline(cooking, 1000), 2000)
  assert.equal(reopenDeadline(cooking, 2000), 2900)
  assert.equal(reopenDeadline(cooking, 3800), 4000)
  assert.equal(reopenDeadline(cooking, 4000), null)
  assert.equal(reopenDeadline(meal, 1900), null)
  assert.equal(reopenDeadline(meal, 2000), 2900)
  assert.equal(reopenDeadline({ ...meal, status: 'cancelled' }, 2000), 2900)
  assert.equal(reopenDeadline({ ...meal, status: 'done' }, 2000), null)
})
