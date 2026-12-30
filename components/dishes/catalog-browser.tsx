'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useLocale } from '@/components/i18n-provider'
import { useTabMemory } from '@/components/tab-memory'
import { useDishPreferences, useSavedDishIds } from './preferences'
import { FREQUENT, PICKED, SAVED } from './dish-filter'
import type { Catalog, DishPage, Filters } from '@/lib/catalog-page'

function usePages(
  catalog: Catalog,
  filter: Filters,
  enabled = true,
  initialQuery = '',
) {
  const memory = useTabMemory()
  const router = useRouter()
  const zh = useLocale() === 'zh'
  const key = JSON.stringify({ version: catalog.version, ...filter })
  const cached = memory.catalog.get(key)
  const first = Object.keys(filter).length === 0 ? catalog.first : undefined
  const [page, setPage] = useState<{ key: string; data: DishPage } | null>(null)
  const exact = page?.key === key ? page.data : (cached ?? first)
  // 切换筛选条件或输入关键词期间保留上一份列表，避免整页清空闪烁与高度坍塌。
  const [retained, setRetained] = useState<DishPage | undefined>(exact)
  if (exact && retained !== exact) {
    setRetained(exact)
  }
  const [request, setRequest] = useState<{
    key: string
    offset: number
  } | null>(null)
  const [failure, setFailure] = useState('')
  const offset = request?.key === key ? request.offset : 0
  const count = exact?.items.length ?? 0
  const needed = enabled && (!exact || (offset === count && offset > 0))
  const failed = failure === key
  const switching = enabled && !exact && !failed
  const data = exact ?? (enabled && !failed ? retained : undefined)
  const delay =
    filter.query && filter.query !== initialQuery && offset === 0 ? 160 : 0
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
        if (offset && exact) next.items = [...exact.items, ...next.items]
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
  }, [key, offset, needed, failed, delay, exact, memory, router])
  const sentinel = useRef<HTMLDivElement>(null)
  const hasMore = exact !== undefined && count < exact.total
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
        {zh ? '加载失败，重试' : 'Loading failed. Retry'}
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
            <Loader2
              aria-hidden="true"
              className="size-4 motion-safe:animate-spin"
            />
            {zh ? '加载中…' : 'Loading…'}
          </>
        )}
        {!needed && !hasMore && (zh ? '已经到底啦' : 'End of list')}
        {exact && (
          <span>
            {count} / {exact.total}
          </span>
        )}
      </div>
    )
  }
  return {
    visible: data?.items ?? [],
    more,
    empty: exact?.total === 0,
    loading: switching,
  }
}

export function useCatalog(
  catalog: Catalog,
  picked?: Set<string>,
  initialQuery = '',
) {
  const memory = useTabMemory()
  const prefs = useDishPreferences()
  const [query, setQuery] = useState(
    picked ? '' : initialQuery || memory.library.query,
  )
  const [tag, setTag] = useState<string | null>(
    picked || initialQuery ? null : memory.library.tag,
  )
  const savedIds = useSavedDishIds(tag === SAVED)
  // 在「已点」视图中取消勾选时保留原菜位，避免每次点击都重新请求接口并支持立即反悔。
  const [pickedFreeze, setPickedFreeze] = useState<string[] | null>(null)
  if (tag !== PICKED && pickedFreeze !== null) {
    setPickedFreeze(null)
  } else if (tag === PICKED && picked) {
    if (picked.size === 0) {
      setTag(null)
      if (pickedFreeze !== null) setPickedFreeze(null)
    } else if (pickedFreeze === null) {
      setPickedFreeze([...picked])
    } else {
      const additions = [...picked].filter((id) => !pickedFreeze.includes(id))
      if (additions.length > 0) setPickedFreeze([...pickedFreeze, ...additions])
    }
  }
  useEffect(() => {
    if (!picked) memory.saveLibrary({ query, tag })
  }, [query, tag, picked, memory])
  const filter: Filters = {}
  if (query.trim()) filter.query = query.trim()
  if (tag === SAVED) filter.ids = [...savedIds]
  else if (tag === FREQUENT) {
    filter.ids = [...(prefs?.frequent.keys() ?? [])]
    filter.ranked = true
  } else if (tag === PICKED) filter.ids = pickedFreeze ?? [...(picked ?? [])]
  else if (tag) filter.tag = tag
  const pages = usePages(catalog, filter, true, initialQuery)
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
