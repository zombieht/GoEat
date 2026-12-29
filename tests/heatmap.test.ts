import assert from 'node:assert/strict'
import test from 'node:test'
import { heatmapDays, heatmapIndex, heatmapMonths } from '../lib/heatmap'

test('贡献墙按周日对齐，保留闰日并停在家庭时区的今天', () => {
  const days = heatmapDays('2024-03-02', 1)
  assert.equal(days.length, 7)
  assert.equal(days[0], '2024-02-25')
  assert.equal(days[4], '2024-02-29')
  assert.equal(days.at(-1), '2024-03-02')
  assert.equal(heatmapDays('2024-03-03', 1).length, 8)
})

test('贡献墙按列定位日期，间隙和未来日期不显示提示', () => {
  assert.equal(heatmapIndex(4, 5, 8), 0)
  assert.equal(heatmapIndex(14, 8, 8), 7)
  for (const [x, y] of [
    [11, 0],
    [1, 12],
    [14, 14],
    [-1, 3],
    [0, 98],
  ]) {
    assert.equal(heatmapIndex(x, y, 8), -1)
  }
})

test('月份坐标按月初所在列对齐，跨年后回到一月', () => {
  assert.deepEqual(heatmapMonths([]), [])
  assert.deepEqual(heatmapMonths(heatmapDays('2025-02-01', 9)), [
    { col: 0, month: 12 },
    { col: 4, month: 1 },
    { col: 8, month: 2 },
  ])
})

test('同列或相邻列跨月时仅保留新月份，相隔两列则均保留', () => {
  assert.deepEqual(heatmapMonths(heatmapDays('2024-03-02', 1)), [
    { col: 0, month: 3 },
  ])
  assert.deepEqual(heatmapMonths(heatmapDays('2024-09-07', 2)), [
    { col: 1, month: 9 },
  ])
  assert.deepEqual(heatmapMonths(heatmapDays('2024-09-07', 3)), [
    { col: 0, month: 8 },
    { col: 2, month: 9 },
  ])
})
