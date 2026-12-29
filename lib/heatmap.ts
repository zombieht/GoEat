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

// 月初落在周中时也标在所在列，间隔不足两列时优先显示较新的月份。
export function heatmapMonths(
  days: string[],
): Array<{ col: number; month: number }> {
  const labels: Array<{ col: number; month: number }> = []
  days.forEach((day, index) => {
    const month = Number(day.slice(5, 7))
    const previous = labels.at(-1)
    if (previous?.month === month) return
    const col = Math.floor(index / 7)
    if (previous && col - previous.col < 2) labels.pop()
    labels.push({ col, month })
  })
  return labels
}
