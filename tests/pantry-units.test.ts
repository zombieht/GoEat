import assert from 'node:assert/strict'
import test from 'node:test'
import { isStepCountUnit, isTraceCookingUnit } from '../lib/pantry'

test('纯计数和中英文计件单位允许逐件加减', () => {
  for (const unit of [null, undefined, '', '  ', '棵', '块', '扎', ' PCS ', 'Boxes', 'tubs']) {
    assert.ok(isStepCountUnit(unit))
    assert.ok(!isTraceCookingUnit(unit))
  }
  for (const unit of ['克', '斤', 'kg', 'lb', '升', 'ml', '未知']) {
    assert.ok(!isStepCountUnit(unit))
    assert.ok(!isTraceCookingUnit(unit))
  }
})

test('烹调微量单位不支持逐件加减', () => {
  for (const unit of ['滴', '撮', '少许', '适量', '勺', '小勺', '大勺', '茶匙', '汤匙', '匙', ' TSP ', 'tbsp', 'pinch', 'drop', 'Drops']) {
    assert.ok(isTraceCookingUnit(unit))
    assert.ok(!isStepCountUnit(unit))
  }
})
