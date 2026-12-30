'use client'

import { useCallback, useEffect } from 'react'
import { Delete } from 'lucide-react'
import { useT } from '@/components/i18n-provider'
import { cn } from '@/lib/utils'

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del']

/** 6 位数字密码键盘（牛奶布艺）。受控：value + onChange。满 6 位触发 onComplete，桌面端支持物理键盘输入。 */
export function PinPad({
  value,
  onChange,
  onComplete,
  length = 6,
  disabled = false,
  error,
}: {
  value: string
  onChange: (v: string) => void
  onComplete?: (v: string) => void
  length?: number
  disabled?: boolean
  error?: boolean
}) {
  const t = useT()
  const press = useCallback(
    (k: string) => {
      if (disabled) return
      if (k === 'del') {
        onChange(value.slice(0, -1))
        return
      }
      if (k === '' || value.length >= length) return
      const next = value + k
      onChange(next)
      if (next.length === length) onComplete?.(next)
    },
    [disabled, value, length, onChange, onComplete],
  )

  useEffect(() => {
    if (disabled) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      if (event.key >= '0' && event.key <= '9') {
        event.preventDefault()
        press(event.key)
      } else if (event.key === 'Backspace') {
        event.preventDefault()
        press('del')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [disabled, press])

  return (
    <div className="pin-pad flex flex-col items-center gap-7">
      {/* 圆点显示 */}
      <div
        aria-hidden="true"
        className={cn('flex gap-3.5', error && 'mf-shake')}
      >
        {Array.from({ length }).map((_, i) => (
          <span
            key={i}
            className={cn(
              'h-3.5 w-3.5 rounded-full transition-colors',
              i < value.length
                ? error
                  ? 'bg-danger'
                  : 'bg-accent'
                : 'mf-inset',
            )}
          />
        ))}
      </div>

      {/* 键盘：每个键为圆角正方形（aspect-square 保证宽高相等） */}
      <div className="grid w-full max-w-[268px] grid-cols-3 gap-3">
        {KEYS.map((k, i) =>
          k === '' ? (
            <span key={i} aria-hidden="true" />
          ) : (
            <button
              key={i}
              type="button"
              disabled={disabled}
              aria-label={k === 'del' ? t('common.backspace') : undefined}
              onClick={() => press(k)}
              className={cn(
                'flex aspect-square w-full items-center justify-center rounded-3xl text-2xl font-medium text-ink',
                k === 'del'
                  ? 'mf-pressable text-secondary'
                  : 'mf-bump mf-pressable',
              )}
            >
              {k === 'del' ? (
                <Delete aria-hidden="true" className="h-6 w-6" />
              ) : (
                k
              )}
            </button>
          ),
        )}
      </div>
    </div>
  )
}
