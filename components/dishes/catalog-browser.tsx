'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useLocale } from '@/components/i18n-provider'
import { useTabMemory } from '@/components/tab-memory'
import { useDishPreferences, useSavedDishIds } from './preferences'
import { FREQUENT, PICKED, SAVED } from './dish-filter'
import type { Catalog, DishPage, Filters } from '@/lib/catalog-page'

function usePages(catalog: Catalog, filter: Filters, enabled = true) {
  const memory = useTabMemory()
  const router = useRouter()
  const zh = useLocale() === 'zh'
  const key = JSON.stringify({ version: catalog.version, ...filter })
  const cached = memory.catalog.get(key)
  const first = Object.keys(filter).length === 0 ? catalog.first : undefined
  const [page, setPage] = useState<{ key: string; data: DishPage } | null>(null)
  const data = page?.key === key ? page.data : (cached ?? first)
  const [request, setRequest] = useState<{
    key: string
    offset: number
  } | null>(null)
  const [failure, setFailure] = useState('')
  const offset = request?.key === key ? request.offset : 0
  const count = data?.items.length ?? 0
  const needed = enabled && (!data || (offset === count && offset > 0))
  const failed = failure === key
  const delay = filter.query && offset === 0 ? 160 : 0
  useEffect(() => {
    if (!needed || failed) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/dishes/page', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...JSON.parse(key), offset }),
          signal: controller.signal,
        })
        if (res.status === 409) {
          router.refresh()
          return
        }
        if (!res.ok) throw Error('Catalog unavailable')
        const next: DishPage = await res.json()
        if (controller.signal.aborted) return
        if (offset && data) next.items = [...data.items, ...next.items]
        memory.catalog.delete(key)
        if (memory.catalog.size >= 8)
          memory.catalog.delete(memory.catalog.keys().next().value!)
        memory.catalog.set(key, next)
        setPage({ key, data: next })
        setRequest(null)
      } catch {
        if (!controller.signal.aborted) setFailure(key)
      }
    }, delay)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [key, offset, needed, failed, delay, data, memory, router])
  const sentinel = useRef<HTMLDivElement>(null)
  const hasMore = count < (data?.total ?? 0)
  useEffect(() => {
    const target = sentinel.current
    if (!enabled || !target || !hasMore || needed || failed) return

    // Observe each page once. A new filter or page gets a fresh observer.
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        observer.disconnect()
        setRequest({ key, offset: count })
      },
      { rootMargin: '0px 0px 300px' },
    )
    observer.observe(target)
    return () => {
      observer.disconnect()
      observer.takeRecords()
    }
  }, [enabled, hasMore, needed, failed, key, count])

  let more = null
  if (enabled && failed) {
    more = (
      <button
        type="button"
        className="mf-outline mt-4 w-full py-3 text-sm font-medium text-accent"
        onClick={() => {
          setFailure('')
          setRequest({ key, offset: count })
        }}
      >
        {zh ? '加载失败，重试' : 'Retry'}
      </button>
    )
  } else if (enabled && (needed || count > 0)) {
    more = (
      <div
        ref={sentinel}
        role="status"
        className="mt-4 flex items-center justify-center gap-2 py-3 text-sm text-secondary"
      >
        {needed && (
          <>
            <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
            {zh ? '加载中…' : 'Loading…'}
          </>
        )}
        {!needed && !hasMore && (zh ? '已经到底啦' : 'End of list')}
        {data && <span>{count} / {data.total}</span>}
      </div>
    )
  }
  return { visible: data?.items ?? [], more, empty: data?.total === 0 }
}

export function useCatalog(catalog: Catalog, picked?: Set<string>) {
  const memory = useTabMemory()
  const prefs = useDishPreferences()
  const [query, setQuery] = useState(picked ? '' : memory.library.query)
  const [tag, setTag] = useState<string | null>(
    picked ? null : memory.library.tag,
  )
  const savedIds = useSavedDishIds(tag === SAVED)
  // 最后一项被本人取消或被掌勺人移除时，「已点」入口会消失。
  if (tag === PICKED && picked?.size === 0) setTag(null)
  useEffect(() => {
    if (!picked) memory.saveLibrary({ query, tag })
  }, [query, tag, picked, memory])
  const filter: Filters = {}
  if (query.trim()) filter.query = query.trim()
  if (tag === SAVED) filter.ids = [...savedIds]
  else if (tag === FREQUENT) {
    filter.ids = [...(prefs?.frequent.keys() ?? [])]
    filter.ranked = true
  } else if (tag === PICKED) filter.ids = [...(picked ?? [])]
  else if (tag) filter.tag = tag
  const pages = usePages(catalog, filter)
  return { ...pages, query, setQuery, tag, setTag, tags: catalog.tags }
}

export function useArchived(catalog: Catalog) {
  const memory = useTabMemory()
  const [open, setOpen] = useState(memory.library.archived)
  const pages = usePages(
    catalog,
    { archived: true },
    open && catalog.archived > 0,
  )
  return {
    ...pages,
    open,
    toggle() {
      memory.saveLibrary({ archived: !open })
      setOpen(!open)
    },
  }
}
