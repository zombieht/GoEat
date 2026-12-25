const DAY = 86_400_000

// 日期来自家庭时区，使用 UTC 日历计算格子，避免浏览器时区和夏令时影响。
export function heatmapDays(today: string, weeks: number) {
  const end = Date.parse(today)
  const first = end - (weeks * 7 - 1) * DAY
  const start = first - new Date(first).getUTCDay() * DAY
  return Array.from({ length: (end - start) / DAY + 1 }, (_, index) =>
    new Date(start + index * DAY).toISOString().slice(0, 10),
  )
}

export const CELL = 11
export const STEP = CELL + 3

export function heatmapIndex(x: number, y: number, length: number) {
  if (x < 0 || y < 0 || x % STEP >= CELL || y % STEP >= CELL || y >= 7 * STEP)
    return -1
  const index = Math.floor(x / STEP) * 7 + Math.floor(y / STEP)
  return index < length ? index : -1
}
