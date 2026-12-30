'use client'

import { useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import type { View } from '@/lib/sync'

export function LiveSync({
  view,
  version,
  deadline,
  onChange,
}: {
  view: View
  version: string
  deadline?: number
  onChange?: () => void
}) {
  const router = useRouter()
  const callback = useRef(onChange)
  useEffect(() => {
    callback.current = onChange
  }, [onChange])

  const current = useRef(version)
  useEffect(() => {
    current.current = version
  }, [version])

  useEffect(() => {
    const path = '/api/sync?view=' + view
    let stream: EventSource | undefined
    let retry: ReturnType<typeof setTimeout>
    let watchdog: ReturnType<typeof setTimeout>
    let refresh: ReturnType<typeof setTimeout>
    let abort: AbortController | undefined
    let attempts = 0

    function receive(next: string) {
      if (current.current === next) return
      clearTimeout(refresh)
      // 本机 Server Action 可能已携带最新页面，避免重复刷新。
      refresh = setTimeout(() => {
        if (current.current !== next) {
          if (callback.current) callback.current()
          else router.refresh()
        }
      }, 180)
    }

    function stop() {
      stream?.close()
      abort?.abort()
      clearTimeout(watchdog)
      clearTimeout(retry)
      clearTimeout(refresh)
    }

    async function fallback() {
      stop()
      const request = new AbortController()
      abort = request
      watchdog = setTimeout(() => request.abort(), 8000)
      try {
        const response = await fetch(path, {
          cache: 'no-store',
          signal: request.signal,
        })
        if (response.status === 401) {
          router.refresh()
          return
        }
        if (response.ok) receive(await response.text())
      } catch {
        /* 网络恢复后继续 */
      }
      if (abort !== request || document.hidden) return
      clearTimeout(watchdog)
      attempts++
      retry = setTimeout(attempts % 5 === 0 ? connect : fallback, 3000)
    }

    function connect() {
      stop()
      abort = undefined
      if (document.hidden) return
      if (!window.EventSource) {
        void fallback()
        return
      }
      stream = new EventSource(path)
      watchdog = setTimeout(fallback, 5000)
      stream.onmessage = (event) => {
        attempts = 0
        receive(event.data)
        clearTimeout(watchdog)
        watchdog = setTimeout(fallback, 25000)
      }
      stream.onerror = fallback
    }

    connect()
    document.addEventListener('visibilitychange', connect)
    window.addEventListener('online', connect)
    return () => {
      stop()
      abort = undefined
      document.removeEventListener('visibilitychange', connect)
      window.removeEventListener('online', connect)
    }
  }, [router, view])

  useEffect(() => {
    if (!deadline) return
    const ms = deadline * 1000 - Date.now()
    if (ms > 2147483000) return
    const timer = setTimeout(() => router.refresh(), Math.max(0, ms) + 500)
    return () => clearTimeout(timer)
  }, [deadline, router])
  return null
}
