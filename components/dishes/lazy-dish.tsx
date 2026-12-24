'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useLocale } from '@/components/i18n-provider'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { DishDetails } from './dish-details'
import type { Dish } from '@/lib/db/schema'

export function LazyDish({
  id,
  name,
  onClose,
  footer,
  bottomSheet,
}: {
  id: string
  name: string
  onClose: () => void
  bottomSheet?: boolean
  footer?: (dish: Dish) => ReactNode
}) {
  const [dish, setDish] = useState<Dish | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const zh = useLocale() === 'zh'
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const response = await fetch('/api/dishes/' + encodeURIComponent(id), {
          signal: controller.signal,
        })
        if (!response.ok) throw Error('Recipe unavailable')
        const detail = await response.json()
        if (!controller.signal.aborted) setDish(detail)
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
    }
    void load()
    return () => controller.abort()
  }, [id, attempt])
  const toggle = (open: boolean) => {
    if (!open) onClose()
  }
  return (
    <Dialog open onOpenChange={toggle}>
      <DialogContent
        title={dish?.name ?? name}
        bottomSheet={bottomSheet}
        className={
          bottomSheet
            ? 'flex max-h-[90dvh] flex-col'
            : 'max-h-[90dvh] overflow-y-auto'
        }
      >
        {dish ? (
          <>
            <div
              className={
                bottomSheet
                  ? 'min-h-0 overflow-y-auto overscroll-contain'
                  : undefined
              }
            >
              <DishDetails dish={dish} />
            </div>
            {footer && (
              <div className="shrink-0 pt-4 empty:hidden">{footer(dish)}</div>
            )}
          </>
        ) : failed ? (
          <button
            className="mf-outline w-full py-3"
            onClick={() => {
              setFailed(false)
              setAttempt((n) => n + 1)
            }}
          >
            {zh ? '未能加载菜谱，点击重试' : 'Could not load recipe. Retry'}
          </button>
        ) : (
          <p role="status" className="text-sm text-secondary">
            {zh ? '正在加载菜谱…' : 'Loading recipe…'}
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}
