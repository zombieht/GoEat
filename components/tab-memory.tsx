'use client'
import { createContext, useContext, useLayoutEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { createFavoriteChanges } from '@/lib/favorite-changes'
import { createDishDetailCache } from '@/lib/dish-detail-cache'
import type { HistoryPage } from '@/lib/meal-history'
import type { DishPage } from '@/lib/catalog-page'

function createMemory() {
  let target = ''
  const scroll = new Map<string, number>()
  let library = { query: '', tag: null as string | null, archived: false }
  return {
    remember(path: string, href: string, y: number) {
      if (path === href) return
      if (path.split('/').length === 2) scroll.set(path, y)
      target = href
    },
    visited(path: string) {
      return scroll.has(path)
    },
    restore(path: string) {
      if (target !== path) return
      target = ''
      return scroll.get(path) ?? 0
    },
    favorites: createFavoriteChanges(),
    dishDetails: createDishDetailCache(),
    catalog: new Map<string, DishPage>(),
    history: new Map<boolean, { scope: string; pages: HistoryPage[] }>(),
    get library() {
      return library
    },
    saveLibrary(patch: Partial<typeof library>) {
      library = { ...library, ...patch }
    },
  }
}

const Context = createContext<ReturnType<typeof createMemory> | null>(null)

// One instance per authenticated layout. No browser storage survives logout.
export function TabMemory({ children }: { children: React.ReactNode }) {
  const [memory] = useState(createMemory)
  return <Context.Provider value={memory}>{children}</Context.Provider>
}
export function useTabMemory() {
  const memory = useContext(Context)
  if (!memory) throw Error('TabMemory required')
  return memory
}

export function useTabNavigation() {
  const memory = useTabMemory()
  const pathname = usePathname()
  return {
    remember: (href: string) => memory.remember(pathname, href, window.scrollY),
    visited: memory.visited,
  }
}

// Mount inside the page (after its Suspense fallback), not in the persistent header.
export function RestoreTab() {
  const memory = useTabMemory()
  const pathname = usePathname()
  useLayoutEffect(() => {
    const y = memory.restore(pathname)
    if (y === undefined) return
    let frame = requestAnimationFrame(() =>
      window.scrollTo({ top: y, behavior: 'instant' }),
    )
    const main = document.querySelector('main')
    if (!main || !y) return () => cancelAnimationFrame(frame)
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        window.scrollTo({ top: y, behavior: 'instant' })
        if (window.scrollY >= y - 1) observer.disconnect()
      })
    })
    observer.observe(main)
    function stop() {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
    const timeout = setTimeout(stop, 1200)
    window.addEventListener('touchstart', stop, { once: true })
    window.addEventListener('wheel', stop, { once: true })
    return () => {
      clearTimeout(timeout)
      window.removeEventListener('touchstart', stop)
      window.removeEventListener('wheel', stop)
      stop()
    }
  }, [pathname, memory])
  return null
}
