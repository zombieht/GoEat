'use client'

import { useEffect, useRef } from 'react'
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
  const zh = useLocale() === 'zh'
  const width = Math.ceil(days.length / 7) * STEP - 3
  const height = 7 * STEP - 3

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    function draw(target: HTMLCanvasElement) {
      const scale = Math.min(window.devicePixelRatio || 1, 3)
      target.width = Math.ceil(width * scale)
      target.height = Math.ceil(height * scale)
      const context = target.getContext('2d')
      if (!context) return
      context.scale(scale, scale)
      const style = getComputedStyle(target)
      const empty = style.color
      const active = style.borderTopColor
      counts.forEach((count, index) => {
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
  }, [counts, width, height])

  return (
    <div>
      <p className="mb-1.5 text-xs font-medium text-secondary">{label}</p>
      <div className="overflow-x-auto">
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
            event.currentTarget.title =
              index < 0
                ? ''
                : days[index] + ' · ' + counts[index] + (zh ? ' 次' : '')
          }}
        />
      </div>
    </div>
  )
}
