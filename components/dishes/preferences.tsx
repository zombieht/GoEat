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
import { setFavorite } from '@/lib/actions/favorites'

type Selection = { asOf: number; saved: string[]; frequent: string[] }

function usePreferences(initial: Selection) {
  const { favorites } = useTabMemory()
  const changes = useSyncExternalStore(
    favorites.subscribe,
    favorites.snapshot,
    favorites.snapshot,
  )
  const saved = useMemo(
    () => resolveFavorites(initial.saved, initial.asOf, changes),
    [initial.saved, initial.asOf, changes],
  )
  const [error, setError] = useState(false)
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
      }
    },
    [favorites],
  )
  return { saved, frequent, toggle, error }
}
const Preferences = createContext<ReturnType<typeof usePreferences> | null>(
  null,
)
export function DishPreferences({
  initial,
  children,
}: {
  initial: Selection
  children: React.ReactNode
}) {
  const value = usePreferences(initial)
  const zh = useLocale() === 'zh'
  return (
    <Preferences.Provider value={value}>
      {value.error && (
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
export function Favorite({
  dish,
  floating = false,
}: {
  dish: { id: string; name: string }
  floating?: boolean
}) {
  const prefs = useDishPreferences()
  if (!prefs) return null
  return (
    <FavoriteButton
      dish={dish}
      floating={floating}
      selected={prefs.saved.has(dish.id)}
      toggle={prefs.toggle}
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
