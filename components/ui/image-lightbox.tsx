'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react'
import { useLocale, useT } from '@/components/i18n-provider'

const MIN_SCALE = 1
const MAX_SCALE = 3
const STEP_SCALE = 0.5

function clampScale(value: number) {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(value * 100) / 100))
}

function touchDistance(touches: TouchList) {
  const dx = touches[0].clientX - touches[1].clientX
  const dy = touches[0].clientY - touches[1].clientY
  return Math.hypot(dx, dy)
}

export function ImageLightbox({
  src,
  alt,
  title,
  onPrev,
  onNext,
  hasPrev = false,
  hasNext = false,
  counter,
  onClose,
}: {
  src: string
  alt: string
  title?: string
  onPrev?: () => void
  onNext?: () => void
  hasPrev?: boolean
  hasNext?: boolean
  counter?: string
  onClose: () => void
}) {
  const zh = useLocale() === 'zh'
  const t = useT()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const pinchRef = useRef<{ distance: number; scale: number } | null>(null)
  const [scale, setScale] = useState(1)
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null)
  const scaleRef = useRef(1)

  useEffect(() => {
    scaleRef.current = scale
  }, [scale])

  // 切换图片时自动重置缩放并滚回顶部。
  const [prevSrc, setPrevSrc] = useState(src)
  if (prevSrc !== src) {
    setPrevSrc(src)
    setScale(1)
  }
  useEffect(() => {
    const scroller = scrollerRef.current
    if (scroller) {
      scroller.scrollTop = 0
      scroller.scrollLeft = 0
    }
  }, [src])

  // 使用原生 showModal() 进入 Top Layer，避免与 Radix Dialog 竞争层级和焦点。
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [])

  const zoomBy = useCallback((delta: number) => {
    setScale((current) => clampScale(current + delta))
  }, [])

  const toggleZoom = useCallback(() => {
    setScale((current) => (current > 1.05 ? 1 : 2))
  }, [])

  // 键盘快捷键：左右切图、+/- 缩放、0 重置。
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'ArrowLeft' && hasPrev && onPrev) {
        event.preventDefault()
        onPrev()
      } else if (event.key === 'ArrowRight' && hasNext && onNext) {
        event.preventDefault()
        onNext()
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault()
        zoomBy(STEP_SCALE)
      } else if (event.key === '-') {
        event.preventDefault()
        zoomBy(-STEP_SCALE)
      } else if (event.key === '0') {
        event.preventDefault()
        setScale(1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [hasPrev, hasNext, onPrev, onNext, zoomBy])

  // 支持双指捏合缩放与桌面端 Ctrl/Cmd + 滚轮缩放，单指保持原生惯性滚动。
  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return

    function onTouchStart(event: TouchEvent) {
      if (event.touches.length === 2) {
        pinchRef.current = {
          distance: touchDistance(event.touches),
          scale: scaleRef.current,
        }
      }
    }
    function onTouchMove(event: TouchEvent) {
      if (event.touches.length === 2 && pinchRef.current) {
        event.preventDefault()
        const ratio =
          touchDistance(event.touches) / Math.max(1, pinchRef.current.distance)
        setScale(clampScale(pinchRef.current.scale * ratio))
      }
    }
    function onTouchEnd(event: TouchEvent) {
      if (event.touches.length < 2) pinchRef.current = null
    }
    function onWheel(event: WheelEvent) {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      zoomBy(event.deltaY < 0 ? 0.25 : -0.25)
    }

    scroller.addEventListener('touchstart', onTouchStart, { passive: true })
    scroller.addEventListener('touchmove', onTouchMove, { passive: false })
    scroller.addEventListener('touchend', onTouchEnd, { passive: true })
    scroller.addEventListener('touchcancel', onTouchEnd, { passive: true })
    scroller.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      scroller.removeEventListener('touchstart', onTouchStart)
      scroller.removeEventListener('touchmove', onTouchMove)
      scroller.removeEventListener('touchend', onTouchEnd)
      scroller.removeEventListener('touchcancel', onTouchEnd)
      scroller.removeEventListener('wheel', onWheel)
    }
  }, [zoomBy])

  const loading = loadedSrc !== src
  const displayTitle = title ?? alt
  const showNav = Boolean(onPrev || onNext)

  return (
    <dialog
      ref={dialogRef}
      aria-label={displayTitle}
      className="mf-lightbox"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      {/* 顶部工具栏 */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-black/45 px-3 pb-2.5 pt-[calc(env(safe-area-inset-top)+10px)] backdrop-blur-md sm:px-5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-white sm:text-base">
            {displayTitle}
          </p>
          {counter && (
            <p className="text-xs tabular-nums text-white/60">{counter}</p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={scale <= MIN_SCALE}
            aria-label={zh ? '缩小' : 'Zoom out'}
            onClick={() => zoomBy(-STEP_SCALE)}
            className="flex h-9 w-9 items-center justify-center rounded-full text-white/85 hover:bg-white/10 disabled:opacity-35"
          >
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setScale(1)}
            aria-label={zh ? '重置缩放' : 'Reset zoom'}
            title={zh ? '重置缩放' : 'Reset zoom'}
            className="flex h-9 min-w-[3.25rem] items-center justify-center gap-1 rounded-full px-2 text-xs font-medium tabular-nums text-white/90 hover:bg-white/10"
          >
            {Math.round(scale * 100)}%
            {scale > 1.05 && <RotateCcw className="h-3 w-3 opacity-75" />}
          </button>
          <button
            type="button"
            disabled={scale >= MAX_SCALE}
            aria-label={zh ? '放大' : 'Zoom in'}
            onClick={() => zoomBy(STEP_SCALE)}
            className="flex h-9 w-9 items-center justify-center rounded-full text-white/85 hover:bg-white/10 disabled:opacity-35"
          >
            <Plus className="h-4 w-4" />
          </button>
          <a
            href={src}
            download
            aria-label={zh ? '下载原图' : 'Download image'}
            title={zh ? '下载原图' : 'Download image'}
            className="flex h-9 w-9 items-center justify-center rounded-full text-white/85 hover:bg-white/10"
          >
            <Download className="h-4 w-4" />
          </a>
          <button
            type="button"
            aria-label={t('common.close')}
            onClick={onClose}
            className="ml-1 flex h-9 w-9 items-center justify-center rounded-full bg-white/12 text-white hover:bg-white/20"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* 滚动与缩放舞台：按百分比调整图片逻辑宽度，避免 transform 放大后边缘裁切无法滚到头 */}
      <div
        ref={scrollerRef}
        className="relative min-h-0 flex-1 overflow-auto overscroll-contain px-3 py-4 sm:px-6"
        onClick={(event) => {
          if (event.target === event.currentTarget && scale <= 1.05) {
            onClose()
          }
        }}
      >
        {loading && (
          <div className="pointer-events-none sticky top-1/2 z-10 flex justify-center">
            <span className="flex items-center gap-2 rounded-full bg-black/70 px-3.5 py-2 text-xs text-white/90">
              <Loader2 className="h-4 w-4 motion-safe:animate-spin" />
              {zh ? '加载原图…' : 'Loading…'}
            </span>
          </div>
        )}
        <div
          className="mx-auto flex justify-center"
          style={{
            width:
              scale === 1
                ? 'min(100%, 780px)'
                : `calc(min(100%, 780px) * ${scale})`,
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={alt}
            onLoad={() => setLoadedSrc(src)}
            onError={() => setLoadedSrc(src)}
            onDoubleClick={toggleZoom}
            draggable={false}
            className={
              'block h-auto w-full select-none rounded-xl shadow-2xl transition-[width] duration-150 ' +
              (scale > 1.05 ? 'cursor-zoom-out' : 'cursor-zoom-in')
            }
          />
        </div>
      </div>

      {/* 底部提示 / 图册切换栏 */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-t border-white/10 bg-black/45 px-4 pb-[calc(env(safe-area-inset-bottom)+10px)] pt-2.5 text-sm text-white/85 backdrop-blur-md">
        {showNav ? (
          <>
            <button
              type="button"
              disabled={!hasPrev}
              onClick={onPrev}
              className="flex min-h-9 items-center gap-1 rounded-full px-3 hover:bg-white/10 disabled:opacity-30"
            >
              <ChevronLeft className="h-4 w-4" />
              {zh ? '上一张' : 'Previous'}
            </button>
            <span className="hidden text-xs text-white/55 sm:inline">
              {zh ? '双击图片可放大，支持方向键切换' : 'Double-click to zoom · Arrow keys to switch'}
            </span>
            <button
              type="button"
              disabled={!hasNext}
              onClick={onNext}
              className="flex min-h-9 items-center gap-1 rounded-full px-3 hover:bg-white/10 disabled:opacity-30"
            >
              {zh ? '下一张' : 'Next'}
              <ChevronRight className="h-4 w-4" />
            </button>
          </>
        ) : (
          <p className="w-full text-center text-xs text-white/55">
            {zh
              ? '双击或双指捏合缩放 · 下滑浏览完整长图'
              : 'Double-tap or pinch to zoom · Scroll to read'}
          </p>
        )}
      </div>
    </dialog>
  )
}
