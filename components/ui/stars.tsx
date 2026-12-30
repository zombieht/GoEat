'use client'

import { Star } from 'lucide-react'
import { useLocale } from '@/components/i18n-provider'

export function Stars({
  value,
  onChange,
  size = 20,
}: {
  value: number
  onChange?: (v: number) => void
  size?: number
}) {
  const zh = useLocale() === 'zh'
  return (
    <div
      className="inline-flex items-center"
      role={onChange ? 'group' : 'img'}
      aria-label={zh ? `${value} 星，共 5 星` : `${value} out of 5 stars`}
    >
      {[1, 2, 3, 4, 5].map((n) => {
        const star = (
          <Star
            aria-hidden="true"
            size={size}
            className={
              n <= value
                ? 'fill-[#f0b429] text-[#f0b429]'
                : 'fill-none text-secondary/40'
            }
          />
        )
        return onChange ? (
          <button
            key={n}
            type="button"
            aria-label={zh ? `${n} 星` : `${n} ${n === 1 ? 'star' : 'stars'}`}
            aria-pressed={value === n}
            onClick={() => onChange(n)}
            className="mf-pressable grid size-11 place-items-center"
          >
            {star}
          </button>
        ) : (
          <span key={n}>{star}</span>
        )
      })}
    </div>
  )
}
