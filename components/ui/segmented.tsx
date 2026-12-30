'use client'

import { cn } from '@/lib/utils'

export interface SegmentOption<T extends string> {
  value: T
  label: string
}

/**
 * 分段选择器（Pill Picker）
 * 外层 trough 凹槽 + 内层纯 CSS 滑动的白色浮起 bump（GPU transform 过渡，零动画库依赖）
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  className,
}: {
  options: SegmentOption<T>[]
  value: T
  onChange: (v: T) => void
  className?: string
  /** 保留兼容签名，纯 CSS 实现无需 layoutId */
  layoutId?: string
}) {
  const activeIndex = options.findIndex((opt) => opt.value === value)
  return (
    <div className={cn('mf-trough relative flex p-1', className)}>
      {activeIndex >= 0 && (
        <span aria-hidden="true" className="pointer-events-none absolute inset-1">
          <span
            className="mf-bump mf-segmented-thumb block h-full rounded-full"
            style={{
              width: `calc(100% / ${options.length})`,
              transform: `translateX(${activeIndex * 100}%)`,
            }}
          />
        </span>
      )}
      {options.map((opt) => {
        const active = opt.value === value
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              'relative z-10 flex-1 rounded-full px-3 py-2 text-sm font-medium transition-colors',
              active ? 'text-accent' : 'text-secondary',
            )}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}
