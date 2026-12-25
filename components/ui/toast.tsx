'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'
import { useLocale, useT } from '@/components/i18n-provider'
import { cn } from '@/lib/utils'

export type ToastTone = 'success' | 'error' | 'info'

type ToastItem = {
  id: number
  tone: ToastTone
  message: string
  duration: number
}

export type ToastApi = {
  show: (message: string, tone?: ToastTone, duration?: number) => number
  success: (message: string, duration?: number) => number
  error: (message: string, duration?: number) => number
  info: (message: string, duration?: number) => number
  dismiss: (id: number) => void
}

const DEFAULT_DURATION: Record<ToastTone, number> = {
  success: 2600,
  info: 3000,
  error: 4200,
}

const MAX_TOASTS = 3

const NOOP_API: ToastApi = {
  show: () => 0,
  success: () => 0,
  error: () => 0,
  info: () => 0,
  dismiss: () => {},
}

// 拆分操作 Context 与队列渲染，调用 useToast() 的业务组件不会随 Toast 增删重渲染。
const ToastActionContext = createContext<ToastApi>(NOOP_API)

function announce(message: string) {
  const doc = document as Document & { ariaNotify?: (text: string) => void }
  if (typeof doc.ariaNotify === 'function') {
    try {
      doc.ariaNotify(message)
    } catch {
      // 回退到 DOM live region
    }
  }
}

function ToastCard({
  item,
  onDismiss,
}: {
  item: ToastItem
  onDismiss: (id: number) => void
}) {
  const t = useT()
  const [paused, setPaused] = useState(false)
  const remainingRef = useRef(item.duration)
  const startedAtRef = useRef(0)

  useEffect(() => {
    if (paused || item.duration <= 0) return
    startedAtRef.current = Date.now()
    const timer = setTimeout(() => onDismiss(item.id), remainingRef.current)
    return () => {
      clearTimeout(timer)
      const elapsed = Date.now() - startedAtRef.current
      remainingRef.current = Math.max(400, remainingRef.current - elapsed)
    }
  }, [item.id, item.duration, paused, onDismiss])

  const Icon =
    item.tone === 'success'
      ? CheckCircle2
      : item.tone === 'error'
        ? AlertCircle
        : Info

  return (
    <div
      className={cn(
        'mf-toast pointer-events-auto flex w-full max-w-sm items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-sm shadow-[0_10px_30px_rgba(var(--mf-shadow)/0.16)]',
        item.tone === 'error'
          ? 'border-danger/30 bg-surface text-ink'
          : 'border-[rgba(var(--mf-shadow)/0.12)] bg-surface text-ink',
      )}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          setPaused(false)
        }
      }}
    >
      <Icon
        aria-hidden="true"
        className={cn(
          'h-[18px] w-[18px] shrink-0',
          item.tone === 'success' && 'text-accent',
          item.tone === 'error' && 'text-danger',
          item.tone === 'info' && 'text-secondary',
        )}
      />
      <span className="min-w-0 flex-1 break-words leading-5 font-medium">
        {item.message}
      </span>
      <button
        type="button"
        aria-label={t('common.close')}
        onClick={() => onDismiss(item.id)}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-secondary hover:bg-trough hover:text-ink"
      >
        <X aria-hidden="true" className="h-4 w-4" />
      </button>
    </div>
  )
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const zh = useLocale() === 'zh'
  const [items, setItems] = useState<ToastItem[]>([])
  const [announcement, setAnnouncement] = useState('')
  const nextId = useRef(1)
  const regionRef = useRef<HTMLDivElement>(null)

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const show = useCallback(
    (message: string, tone: ToastTone = 'info', duration?: number) => {
      const text = message.trim()
      if (!text) return 0
      const id = nextId.current++
      const ms = duration ?? DEFAULT_DURATION[tone]
      setItems((prev) => {
        // 避免同内容短时重复堆叠
        const deduped = prev.filter(
          (item) => !(item.message === text && item.tone === tone),
        )
        return [...deduped.slice(-(MAX_TOASTS - 1)), { id, tone, message: text, duration: ms }]
      })
      setAnnouncement(text)
      announce(text)
      return id
    },
    [],
  )

  const api = useMemo<ToastApi>(
    () => ({
      show,
      success: (message, duration) => show(message, 'success', duration),
      error: (message, duration) => show(message, 'error', duration),
      info: (message, duration) => show(message, 'info', duration),
      dismiss,
    }),
    [show, dismiss],
  )

  // 有消息时提升到原生 Top Layer（popover="manual"），确保在模态弹窗与灯箱上方也清晰可见。
  useEffect(() => {
    const el = regionRef.current
    if (!el || typeof el.showPopover !== 'function') return
    try {
      if (items.length > 0) {
        if (!el.matches(':popover-open')) el.showPopover()
      } else if (el.matches(':popover-open')) {
        el.hidePopover()
      }
    } catch {
      // 忽略浏览器状态边界异常
    }
  }, [items.length])

  return (
    <ToastActionContext.Provider value={api}>
      {children}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
      <div
        ref={regionRef}
        popover="manual"
        role="region"
        aria-label={zh ? '消息提示' : 'Notifications'}
        className={cn(
          'mf-toast-region pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+12px)] z-[80] mx-auto flex w-full max-w-md flex-col items-center gap-2 bg-transparent p-0 px-4',
          items.length === 0 && 'hidden',
        )}
      >
        {items.map((item) => (
          <ToastCard key={item.id} item={item} onDismiss={dismiss} />
        ))}
      </div>
    </ToastActionContext.Provider>
  )
}

export function useToast(): ToastApi {
  return useContext(ToastActionContext)
}
