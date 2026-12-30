'use client'

import { useState } from 'react'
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
  Loader2,
} from 'lucide-react'
import { useT } from '@/components/i18n-provider'
import { BrandMark } from '@/components/brand-mark'
import { Avatar } from '@/components/ui/avatar'

const TABS = [
  { href: '/home', key: 'nav.home', icon: Home, eager: true },
  { href: '/meals', key: 'nav.meals', icon: UtensilsCrossed, eager: true },
  { href: '/dishes', key: 'nav.dishes', icon: ChefHat, eager: true },
  { href: '/pantry', key: 'nav.pantry', icon: Refrigerator, eager: false },
  { href: '/wall', key: 'nav.wall', icon: Sprout, eager: false },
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

function ProfileTrailing() {
  const { pending } = useLinkStatus()
  return pending ? (
    <Loader2
      aria-hidden="true"
      size={15}
      className="text-accent motion-safe:animate-spin"
    />
  ) : (
    <ChevronDown aria-hidden="true" size={15} />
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
  // 对低频标签页在悬停或触摸开始时按需开启完整预取，兼顾首屏带宽与秒开体验。
  const [warmed, setWarmed] = useState<Record<string, true>>({})
  const warm = (href: string) =>
    setWarmed((prev) => (prev[href] ? prev : { ...prev, [href]: true }))

  // 高频入口（首页/饭局/菜品库/我的）及已访问或悬停预热的标签开启完整预取，进入后由 LiveSync 核对版本。
  function prefetch(href: string, eager: boolean) {
    if (href === pathname) return false
    if (eager || visited(href) || warmed[href]) return true
    return false
  }

  return (
    <header className="kitchen-header">
      <div>
        <Link
          href="/home"
          onNavigate={() => remember('/home')}
          prefetch={pathname === '/home' ? false : true}
          className="flex items-center gap-2.5 text-2xl font-black text-accent"
        >
          <BrandMark size={36} />
          {t('app.name')}
        </Link>
        <nav>
          {TABS.map(({ href, key, icon: Icon, eager }) => (
            <Link
              key={href}
              href={href}
              onNavigate={() => remember(href)}
              onMouseEnter={() => {
                if (!eager) warm(href)
              }}
              onTouchStart={() => {
                if (!eager) warm(href)
              }}
              onFocus={() => {
                if (!eager) warm(href)
              }}
              prefetch={prefetch(href, eager)}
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
          onNavigate={() => remember('/me')}
          prefetch={pathname === '/me' ? false : true}
          aria-current={
            pathname === '/me' ||
            pathname.startsWith('/me/') ||
            pathname.startsWith('/admin')
              ? 'page'
              : undefined
          }
          aria-label={`${name} · ${t('nav.me')}`}
          className="mf-pressable flex items-center gap-2 text-sm font-semibold"
        >
          <Avatar
            size={34}
            name={name}
            src={avatar ? '/api/uploads/' + avatar : null}
          />
          <span className="max-w-24 truncate">{name}</span>
          <ProfileTrailing />
        </Link>
      </div>
    </header>
  )
}
