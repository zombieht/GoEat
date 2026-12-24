'use client'

import { useTabNavigation } from './tab-memory'
import Link, { useLinkStatus } from 'next/link'
import { usePathname } from 'next/navigation'
import {
  Home,
  UtensilsCrossed,
  ChefHat,
  Sprout,
  Refrigerator,
  ChevronDown,
} from 'lucide-react'
import { useT } from '@/components/i18n-provider'
import { BrandMark } from '@/components/brand-mark'
import { Avatar } from '@/components/ui/avatar'

const TABS = [
  { href: '/home', key: 'nav.home', icon: Home },
  { href: '/meals', key: 'nav.meals', icon: UtensilsCrossed },
  { href: '/dishes', key: 'nav.dishes', icon: ChefHat },
  { href: '/pantry', key: 'nav.pantry', icon: Refrigerator },
  { href: '/wall', key: 'nav.wall', icon: Sprout },
] as const

// 由路由管理等待状态，快速连点或取消跳转时不会留下错误的选中项。
function TabIcon({ icon: Icon }: { icon: typeof Home }) {
  const { pending } = useLinkStatus()
  return (
    <span
      className="tab-icon"
      data-pending={pending || undefined}
      aria-busy={pending}
    >
      <Icon size={20} />
    </span>
  )
}

export function BottomNav({
  name,
  avatar,
}: {
  name: string
  avatar: string | null
}) {
  const { remember, visited } = useTabNavigation()
  const pathname = usePathname()
  const t = useT()

  // 完整预取仅限已访问的标签，进入页面后由 LiveSync 核对版本。
  function prefetch(href: string) {
    if (href === pathname) return false
    if (visited(href)) return true
    return href === '/wall' || href === '/pantry' ? false : null
  }

  return (
    <header className="kitchen-header">
      <div>
        <Link
          href="/home"
          prefetch={false}
          className="flex items-center gap-2 text-2xl font-black text-accent"
        >
          <BrandMark size={42} />
          {t('app.name')}
        </Link>
        <nav>
          {TABS.map(({ href, key, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              onNavigate={() => remember(href)}
              prefetch={prefetch(href)}
              aria-current={
                pathname === href || pathname.startsWith(href + '/')
                  ? 'page'
                  : undefined
              }
            >
              <TabIcon icon={Icon} />
              {t(key)}
            </Link>
          ))}
        </nav>
        <Link
          href="/me"
          prefetch={false}
          aria-label={`${name} · ${t('nav.me')}`}
          className="flex items-center gap-2 text-sm font-semibold"
        >
          <Avatar
            size={34}
            name={name}
            src={avatar ? '/api/uploads/' + avatar : null}
          />
          <span className="max-w-24 truncate">{name}</span>
          <ChevronDown aria-hidden="true" size={15} />
        </Link>
      </div>
    </header>
  )
}
