'use client'
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react'
import { useTabMemory } from '@/components/tab-memory'
import { resolveFavorites } from '@/lib/favorite-changes'
import { Heart } from 'lucide-react'
import { useLocale, useT } from '@/components/i18n-provider'
import { useToast } from '@/components/ui/toast'
import { setFavorite } from '@/lib/actions/favorites'

type Selection = { asOf: number; saved: string[]; frequent: string[] }

type PreferencesContextValue = {
  initialSaved: string[]
  initialSavedSet: ReadonlySet<string>
  asOf: number
  frequent: ReadonlyMap<string, number>
  toggle: (id: string, next: boolean) => Promise<void>
}

const Preferences = createContext<PreferencesContextValue | null>(null)
const NOOP_UNSUBSCRIBE = () => () => {}
const EMPTY_MAP: ReadonlyMap<string, { saved: boolean; at: number }> = new Map()
const EMPTY_SET: ReadonlySet<string> = new Set()

export function DishPreferences({
  initial,
  children,
}: {
  initial: Selection
  children: React.ReactNode
}) {
  const { favorites } = useTabMemory()
  const [error, setError] = useState(false)
  const zh = useLocale() === 'zh'
  const toast = useToast()

  const initialSavedSet = useMemo(() => new Set(initial.saved), [initial.saved])
  const frequent = useMemo(
    () => new Map(initial.frequent.map((id, i) => [id, i])),
    [initial.frequent],
  )
  const toggle = useCallback(
    async (id: string, next: boolean) => {
      setError(false)
      try {
        const at = await setFavorite(id, next)
        if (!at) throw Error()
        favorites.record(id, next, at)
      } catch {
        setError(true)
        toast.error(
          zh ? '收藏保存失败，请重试' : 'Could not save favorite. Try again.',
        )
      }
    },
    [favorites, toast, zh],
  )

  // Context value 不依赖动态变更的 favorites 快照，点击收藏不会触发全列表 Context 广播。
  const value = useMemo<PreferencesContextValue>(
    () => ({
      initialSaved: initial.saved,
      initialSavedSet,
      asOf: initial.asOf,
      frequent,
      toggle,
    }),
    [initial.saved, initialSavedSet, initial.asOf, frequent, toggle],
  )

  return (
    <Preferences.Provider value={value}>
      {error && (
        <p role="alert" className="text-danger">
          {zh ? '收藏保存失败，请重试' : 'Could not save favorite. Try again.'}
        </p>
      )}
      {children}
    </Preferences.Provider>
  )
}

export function useDishPreferences() {
  // 公开图册与登录后的菜品库共用筛选栏。
  return useContext(Preferences)
}

/** 仅供「收藏」筛选视图按需订阅完整收藏集合；非收藏视图不订阅全局变更。 */
export function useSavedDishIds(active: boolean): ReadonlySet<string> {
  const prefs = useDishPreferences()
  const { favorites } = useTabMemory()
  const subscribe = useCallback(
    (listener: () => void) =>
      active ? favorites.subscribe(listener) : NOOP_UNSUBSCRIBE(),
    [active, favorites],
  )
  const getSnapshot = useCallback(
    () => (active ? favorites.snapshot() : EMPTY_MAP),
    [active, favorites],
  )
  const changes = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  return useMemo(() => {
    if (!active || !prefs) return EMPTY_SET
    return resolveFavorites(prefs.initialSaved, prefs.asOf, changes)
  }, [active, prefs, changes])
}

export const Favorite = memo(function Favorite({
  dish,
  floating = false,
}: {
  dish: { id: string; name: string }
  floating?: boolean
}) {
  const prefs = useDishPreferences()
  if (!prefs) return null
  return (
    <FavoriteSlot
      dish={dish}
      floating={floating}
      initialSaved={prefs.initialSavedSet.has(dish.id)}
      asOf={prefs.asOf}
      toggle={prefs.toggle}
    />
  )
})

function FavoriteSlot({
  dish,
  floating,
  initialSaved,
  asOf,
  toggle,
}: {
  dish: { id: string; name: string }
  floating: boolean
  initialSaved: boolean
  asOf: number
  toggle: (id: string, next: boolean) => Promise<void>
}) {
  const { favorites } = useTabMemory()
  const subscribe = useCallback(
    (listener: () => void) => favorites.subscribeId(dish.id, listener),
    [favorites, dish.id],
  )
  const getSnapshot = useCallback(
    () => favorites.isSaved(dish.id, initialSaved, asOf),
    [favorites, dish.id, initialSaved, asOf],
  )
  const selected = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  return (
    <FavoriteButton
      dish={dish}
      floating={floating}
      selected={selected}
      toggle={toggle}
    />
  )
}

// 只在当前按钮上预览变更。保存成功后再更新筛选结果，失败时保留原位置。
const FavoriteButton = memo(function FavoriteButton({
  dish,
  floating,
  selected,
  toggle,
}: {
  dish: { id: string; name: string }
  floating: boolean
  selected: boolean
  toggle: (id: string, next: boolean) => Promise<void>
}) {
  const t = useT()
  const [preview, setPreview] = useState<boolean | null>(null)
  const active = preview ?? selected
  return (
    <button
      type="button"
      aria-label={
        t(active ? 'filter.removeFavorite' : 'filter.favorites') +
        ' ' +
        dish.name
      }
      aria-pressed={active}
      disabled={preview !== null}
      onClick={async () => {
        setPreview(!selected)
        await toggle(dish.id, !selected)
        setPreview(null)
      }}
      className={
        'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-secondary active:scale-90 disabled:opacity-50 ' +
        (floating ? 'absolute right-2 top-2 bg-surface/95 shadow-sm' : '')
      }
    >
      <Heart
        size={17}
        className={active ? 'fill-rose-500 text-rose-500' : ''}
      />
    </button>
  )
})
