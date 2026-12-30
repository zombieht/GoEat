'use client'

import { useLayoutEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import { navigationVersion, pushOverlay } from '@/lib/client/overlay-history'

export function useHistoryDismiss(active: boolean, onDismiss: () => void) {
  const dismissRef = useRef(onDismiss)
  useLayoutEffect(() => {
    dismissRef.current = onDismiss
  }, [onDismiss])

  useLayoutEffect(() => {
    if (!active) return
    const version = navigationVersion()
    // 在浏览器返回事件中同步提交关闭，避免下一帧误把已关闭的弹层补回。
    return pushOverlay(
      () => flushSync(() => dismissRef.current()),
      () => version !== navigationVersion(),
    )
  }, [active])
}
