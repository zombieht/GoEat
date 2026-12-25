'use client'

import { useEffect, useState } from 'react'
import { LayoutGrid, List as ListIcon } from 'lucide-react'
import { useT } from '@/components/i18n-provider'
import { parseViewMode, type ViewMode } from '@/lib/view-mode'

export type { ViewMode }

function writeViewCookie(cookieName: string, mode: ViewMode) {
  try {
    document.cookie = `${cookieName}=${mode}; path=/; max-age=31536000; samesite=lax`
  } catch {
    // 忽略 Cookie 写入受限环境
  }
}

/**
 * 网格 / 列表视图，记住每台设备的偏好。
 * 优先使用服务端已读取的 Cookie 偏好避免首帧跳变，同时兼容旧的 localStorage 偏好并自动迁移。
 */
export function useViewMode(
  storageKey: string,
  fallback: ViewMode,
  legacyKey?: string,
  cookieName?: string,
  hasServerPreference = false,
) {
  const [mode, setMode] = useState<ViewMode>(fallback)
  useEffect(() => {
    if (hasServerPreference) return
    try {
      const saved = parseViewMode(
        localStorage.getItem(storageKey) ??
          (legacyKey ? localStorage.getItem(legacyKey) : null) ??
          undefined,
      )
      if (saved) {
        // 首次从旧 localStorage 迁移到 Cookie，后续请求由 SSR 直接输出一致布局。
        if (cookieName) writeViewCookie(cookieName, saved)
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (saved !== fallback) setMode(saved)
      }
    } catch {
      // 隐私模式等：用默认
    }
  }, [storageKey, legacyKey, cookieName, hasServerPreference, fallback])
  const update = (next: ViewMode) => {
    setMode(next)
    if (cookieName) writeViewCookie(cookieName, next)
    try {
      localStorage.setItem(storageKey, next)
      if (legacyKey) localStorage.removeItem(legacyKey)
    } catch {
      // 忽略
    }
  }
  return [mode, update] as const
}

export function ViewModeToggle({
  mode,
  onChange,
}: {
  mode: ViewMode
  onChange: (m: ViewMode) => void
}) {
  const t = useT()
  const next = mode === 'grid' ? 'list' : 'grid'
  return (
    <button
      type="button"
      onClick={() => onChange(next)}
      aria-label={next === 'list' ? t('filter.viewList') : t('filter.viewGrid')}
      className="mf-inset flex h-10 w-10 shrink-0 items-center justify-center text-secondary"
    >
      {mode === 'grid' ? (
        <ListIcon className="h-[18px] w-[18px]" />
      ) : (
        <LayoutGrid className="h-[18px] w-[18px]" />
      )}
    </button>
  )
}
