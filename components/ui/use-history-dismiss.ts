'use client'

import { useLayoutEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import { initializeRouterTransitionModules } from 'next/dist/client/components/router-transition'
import { pushOverlay } from '@/lib/client/overlay-history'

// router.push 可能在 URL 更新前就卸载弹层。Next 16.5 的路由启动通知
// 可区分异步导航与普通关闭。保留项目已配置的客户端监测模块。
let navigation = 0
if (typeof window !== 'undefined') {
  type Modules = Parameters<typeof initializeRouterTransitionModules>[0]
  // Next 随客户端入口同步加载此 CommonJS 模块，服务端不执行。
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const modules: Modules = require('next/dist/lib/require-instrumentation-client')
  initializeRouterTransitionModules([
    ...modules,
    {
      onRouterTransitionStart(url, type) {
        if (
          type !== 'traverse' &&
          new URL(url, location.href).href !== location.href
        ) {
          navigation++
        }
      },
    },
  ])
}

export function useHistoryDismiss(active: boolean, onDismiss: () => void) {
  const dismissRef = useRef(onDismiss)
  useLayoutEffect(() => {
    dismissRef.current = onDismiss
  }, [onDismiss])

  useLayoutEffect(() => {
    if (!active) return
    const version = navigation
    // 在浏览器返回事件中同步提交关闭，避免下一帧误把已关闭的弹层补回。
    return pushOverlay(
      () => flushSync(() => dismissRef.current()),
      () => version !== navigation,
    )
  }, [active])
}
