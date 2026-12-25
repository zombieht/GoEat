'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocale } from '@/components/i18n-provider'
import { CELL, STEP, heatmapIndex } from '@/lib/heatmap'

const LEVEL_ALPHA = [1, 0.42, 0.62, 0.82, 1]

export function ContributionHeatmap({
  counts,
  days,
  label,
}: {
  counts: number[]
  days: string[]
  label: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const lastIndexRef = useRef(-1)
  const [selectedIndex, setSelectedIndex] = useState(-1)
  const zh = useLocale() === 'zh'
  const width = Math.ceil(days.length / 7) * STEP - 3
  const height = 7 * STEP - 3
  const countsKey = counts.join(',')

  const formatCell = useCallback(
    (index: number) =>
      index >= 0 && index < counts.length && index < days.length
        ? days[index] + ' · ' + counts[index] + (zh ? ' 次' : '')
        : '',
    [counts, days, zh],
  )

  const updateTitle = useCallback(
    (canvas: HTMLCanvasElement, index: number) => {
      const title = formatCell(index)
      if (canvas.title !== title) canvas.title = title
    },
    [formatCell],
  )

  // 移动端窄屏下默认滚到最右侧，优先展示最近几周的记录。
  useEffect(() => {
    const scroller = scrollerRef.current
    if (scroller) scroller.scrollLeft = scroller.scrollWidth
  }, [width])

  // 实时刷新时指针可能仍停在同一格。
  useEffect(() => {
    if (ref.current) updateTitle(ref.current, lastIndexRef.current)
  }, [updateTitle])

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const values = countsKey ? countsKey.split(',').map(Number) : []
    function draw(target: HTMLCanvasElement) {
      // 先读取计算样式再写 canvas 尺寸，避免多实例挂载时触发读写交错强制重排。
      const style = getComputedStyle(target)
      const empty = style.color
      const active = style.borderTopColor
      const scale = Math.min(window.devicePixelRatio || 1, 3)
      target.width = Math.ceil(width * scale)
      target.height = Math.ceil(height * scale)
      const context = target.getContext('2d')
      if (!context) return
      context.scale(scale, scale)
      values.forEach((count, index) => {
        context.fillStyle = count ? active : empty
        context.globalAlpha = LEVEL_ALPHA[Math.min(count, 4)]
        const x = Math.floor(index / 7) * STEP
        const y = (index % 7) * STEP
        context.beginPath()
        if (context.roundRect) context.roundRect(x, y, CELL, CELL, 3)
        else context.rect(x, y, CELL, CELL)
        context.fill()
      })
    }
    const theme = window.matchMedia('(prefers-color-scheme: dark)')
    const redraw = () => draw(canvas)
    redraw()
    theme.addEventListener('change', redraw)
    return () => theme.removeEventListener('change', redraw)
  }, [countsKey, width, height])

  const selectedText = formatCell(selectedIndex)

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
        <p className="font-medium text-secondary">{label}</p>
        {selectedText && (
          <span className="tabular-nums text-accent">{selectedText}</span>
        )}
      </div>
      <div ref={scrollerRef} className="overflow-x-auto">
        <canvas
          ref={ref}
          width={width}
          height={height}
          role="img"
          aria-label={label + ' · ' + days[0] + ' – ' + days.at(-1)}
          style={{
            width,
            height,
            color: 'var(--mf-trough)',
            borderColor: 'rgb(var(--mf-accent-soft))',
          }}
          onPointerMove={(event) => {
            const { offsetX, offsetY } = event.nativeEvent
            const index = heatmapIndex(offsetX, offsetY, counts.length)
            if (index === lastIndexRef.current) return
            lastIndexRef.current = index
            updateTitle(event.currentTarget, index)
          }}
          onPointerDown={(event) => {
            const { offsetX, offsetY } = event.nativeEvent
            const index = heatmapIndex(offsetX, offsetY, counts.length)
            setSelectedIndex((prev) => (prev === index ? -1 : index))
          }}
          onPointerLeave={(event) => {
            lastIndexRef.current = -1
            updateTitle(event.currentTarget, -1)
          }}
        />
      </div>
    </div>
  )
}
