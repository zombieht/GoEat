'use client'

import * as React from 'react'
import Link, { useLinkStatus } from 'next/link'
import { ChevronRight, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

/** 内嵌分组列表容器（iOS 风格：圆角卡片 + 行间发丝线） */
export function List({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return <div className={cn('mf-list', className)}>{children}</div>
}

function LinkChevron() {
  const { pending } = useLinkStatus()
  return pending ? (
    <Loader2
      aria-hidden="true"
      className="h-4 w-4 shrink-0 text-accent motion-safe:animate-spin"
    />
  ) : (
    <ChevronRight
      aria-hidden="true"
      className="h-4 w-4 shrink-0 text-secondary/50"
    />
  )
}

type RowProps = {
  leading?: React.ReactNode
  title: React.ReactNode
  subtitle?: React.ReactNode
  trailing?: React.ReactNode
  /** 链接行：右侧自动加 chevron */
  href?: string
  prefetch?: boolean | null
  onClick?: () => void
  chevron?: boolean
  className?: string
}

/** 列表行：前导图标 + 标题/副标题 + 尾部控件/箭头 */
export function Row({
  leading,
  title,
  subtitle,
  trailing,
  href,
  prefetch,
  onClick,
  chevron,
  className,
}: RowProps) {
  const interactive = !!href || !!onClick
  const showChevron = chevron ?? (!!href || (!!onClick && !trailing))

  const body = (
    <>
      {leading}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium text-ink">
          {title}
        </span>
        {subtitle && (
          <span className="mt-0.5 block truncate text-xs text-secondary">
            {subtitle}
          </span>
        )}
      </span>
      {trailing}
    </>
  )

  const cls = cn(
    'mf-row',
    leading ? 'mf-row-inset' : '',
    interactive && 'mf-row-press',
    className,
  )

  if (href) {
    return (
      <Link href={href} prefetch={prefetch} className={cls}>
        {body}
        {showChevron && <LinkChevron />}
      </Link>
    )
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={cls}>
        {body}
        {showChevron && (
          <ChevronRight
            aria-hidden="true"
            className="h-4 w-4 shrink-0 text-secondary/50"
          />
        )}
      </button>
    )
  }
  return (
    <div className={cls}>
      {body}
      {showChevron && (
        <ChevronRight
          aria-hidden="true"
          className="h-4 w-4 shrink-0 text-secondary/50"
        />
      )}
    </div>
  )
}
