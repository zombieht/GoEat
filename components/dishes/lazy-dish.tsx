'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useLocale, useT } from '@/components/i18n-provider'
import { useHistoryDismiss } from '@/components/ui/use-history-dismiss'
import { useTabMemory } from '@/components/tab-memory'
import { DishDetails, type DetailDish } from './dish-details'
import { cn } from '@/lib/utils'
import type { Dish } from '@/lib/db/schema'

const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

export type DishDetailPreview = {
  name: string
  description?: string | null
  imagePath?: string | null
  tags?: string[] | null
  coverSrc?: string
  hasInstructions?: boolean
}

// 复用浏览器已加载的 srcset 档位，避免首开详情再请求另一张封面。
export function readCoverSrc(container: ParentNode | null): string | undefined {
  const img = container?.querySelector('img')
  return img?.naturalWidth ? img.currentSrc || undefined : undefined
}

export function LazyDish({
  id,
  name,
  preview,
  version = '',
  onClose,
  footer,
  bottomSheet,
}: {
  id: string
  name: string
  /** 列表已有的菜品预览信息：打开第 0 帧即刻呈现真实封面/图解，避免动画中途高度暴涨 */
  preview?: DishDetailPreview
  /** 菜品库版本号，用于校验会话级详情缓存有效性 */
  version?: string
  onClose: () => void
  bottomSheet?: boolean
  footer?: (dish: Dish | null) => ReactNode
}) {
  const { dishDetails } = useTabMemory()
  const cacheKey = `${version}:${id}`
  const cached = dishDetails.get(id, version)
  const [loaded, setLoaded] = useState<{ key: string; dish: Dish } | null>(null)
  const dish = cached ?? (loaded?.key === cacheKey ? loaded.dish : null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const zh = useLocale() === 'zh'
  const t = useT()
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const backdropDownRef = useRef(false)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useHistoryDismiss(true, () => onCloseRef.current())

  // O(1) 轻量模态交互：不改 body 样式、不触发 WebKit 全页 inert 遍历，
  // 无论底层加载了多少道菜，开关始终恒定毫秒级响应。
  useEffect(() => {
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    closeRef.current?.focus({ preventScroll: true })

    function onKeyDown(event: KeyboardEvent) {
      // 顶层若有全屏灯箱等原生模态框，优先让顶层处理按键
      if (document.querySelector('dialog[open]')) return
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const panel = panelRef.current
      if (!panel) return
      const focusables = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)]
      if (!focusables.length) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      if (opener && opener.isConnected) {
        opener.focus({ preventScroll: true })
      }
    }
  }, [])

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

  // 完整详情到达前，使用列表已有预览直接渲染封面/图解、标签与简介，锁定首帧高度。
  const displayDish: DetailDish | null =
    dish ??
    (preview
      ? {
          name: preview.name,
          description: preview.description ?? null,
          instructions: null,
          imagePath: preview.imagePath ?? null,
          tags: preview.tags ?? null,
          recipeCard: null,
        }
      : null)
  const loadingExtra = !dish && !failed

  if (typeof document === 'undefined') return null

  return createPortal(
    <div
      className={cn('mf-lite-root', bottomSheet && 'mf-bottom-sheet')}
      onPointerDown={(event) => {
        backdropDownRef.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        if (backdropDownRef.current && event.target === event.currentTarget) {
          onClose()
        }
        backdropDownRef.current = false
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="mf-lite-sheet"
      >
        <div
          aria-hidden="true"
          className="mx-auto mb-4 h-1.5 w-10 shrink-0 rounded-full bg-trough sm:hidden"
        />
        <h2
          id={titleId}
          className="mb-4 shrink-0 pr-10 text-lg font-semibold text-ink"
        >
          {displayDish?.name ?? name}
        </h2>
        <button
          ref={closeRef}
          type="button"
          aria-label={t('common.close')}
          onClick={onClose}
          className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full bg-surface text-secondary hover:text-ink"
        >
          <X aria-hidden="true" className="h-5 w-5" />
        </button>

        {displayDish ? (
          <>
            <div className="min-h-0 overflow-y-auto overscroll-contain">
              <DishDetails
                dish={displayDish}
                coverSrc={preview?.coverSrc}
                loadingDetails={loadingExtra}
              />
              {failed && !dish && (
                <button
                  type="button"
                  className="mf-outline mt-3 w-full py-2.5 text-sm text-accent"
                  onClick={() => {
                    setFailed(false)
                    setAttempt((n) => n + 1)
                  }}
                >
                  {zh
                    ? '未能加载完整做法，点击重试'
                    : 'Could not load full recipe. Retry'}
                </button>
              )}
            </div>
            {footer && (
              <div className="shrink-0 pt-4 empty:hidden">{footer(dish)}</div>
            )}
          </>
        ) : failed ? (
          <button
            type="button"
            className="mf-outline w-full py-3"
            onClick={() => {
              setFailed(false)
              setAttempt((n) => n + 1)
            }}
          >
            {zh ? '未能加载菜谱，点击重试' : 'Could not load recipe. Retry'}
          </button>
        ) : (
          <div
            role="status"
            aria-busy="true"
            className="space-y-4 motion-safe:animate-pulse"
          >
            <span className="sr-only">
              {zh ? '正在加载菜谱…' : 'Loading recipe…'}
            </span>
            <div className="aspect-[4/3] w-full rounded-2xl bg-trough" />
            <div className="flex gap-2">
              <div className="h-6 w-14 rounded-full bg-trough" />
              <div className="h-6 w-16 rounded-full bg-trough" />
            </div>
            <div className="space-y-2">
              <div className="h-4 w-3/4 rounded-full bg-trough" />
              <div className="h-4 w-full rounded-full bg-trough" />
              <div className="h-4 w-5/6 rounded-full bg-trough" />
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
