'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useLocale } from '@/components/i18n-provider'
import { useTabMemory } from '@/components/tab-memory'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { DishDetails } from './dish-details'
import type { Dish } from '@/lib/db/schema'

export function LazyDish({
  id,
  name,
  version = '',
  onClose,
  footer,
  bottomSheet,
}: {
  id: string
  name: string
  /** 菜品库版本号，用于校验会话级详情缓存有效性 */
  version?: string
  onClose: () => void
  bottomSheet?: boolean
  footer?: (dish: Dish) => ReactNode
}) {
  const { dishDetails } = useTabMemory()
  const cacheKey = `${version}:${id}`
  const cached = dishDetails.get(id, version)
  const [loaded, setLoaded] = useState<{ key: string; dish: Dish } | null>(null)
  const dish = cached ?? (loaded?.key === cacheKey ? loaded.dish : null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const zh = useLocale() === 'zh'
  useEffect(() => {
    if (cached) return
    let active = true
    async function load() {
      try {
        const detail = await dishDetails.load(id, version, async () => {
          const response = await fetch(
            '/api/dishes/' + encodeURIComponent(id),
          )
          if (!response.ok) throw Error('Recipe unavailable')
          return (await response.json()) as Dish
        })
        if (active) setLoaded({ key: cacheKey, dish: detail })
      } catch {
        if (active) setFailed(true)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [id, version, cacheKey, cached, attempt, dishDetails])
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
