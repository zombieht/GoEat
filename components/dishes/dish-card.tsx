import * as React from 'react'
import { useT } from '@/components/i18n-provider'
import type { CoverStatus, DishPreview } from '@/lib/dish-list'
import { cn } from '@/lib/utils'
import { DishThumb } from '@/components/dishes/dish-thumb'
import type { Dish } from '@/lib/db/schema'

type CardDish = Pick<Dish, 'name' | 'description' | 'imagePath' | 'tags'> &
  Pick<DishPreview, 'coverStartedAt'>
type DisplayStatus = CoverStatus | 'complete'

// 模型不提供百分比。用分段曲线模拟等待，收到图片前停在 95%。
const progressFrames = [
  [0, 0.05],
  [3, 0.25],
  [10, 0.55],
  [20, 0.75],
  [30, 0.86],
  [60, 0.95],
].map(([seconds, fraction]) => ({
  offset: seconds / 60,
  transform: `scaleX(${fraction})`,
}))

function CoverProgress({
  status,
  startedAt,
}: {
  status: DisplayStatus
  startedAt?: number | null
}) {
  const bar = React.useRef<HTMLSpanElement>(null)
  React.useLayoutEffect(() => {
    const el = bar.current
    if (!el) return
    const current = getComputedStyle(el).transform
    for (const animation of el.getAnimations()) animation.cancel()
    const reduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches
    if (status === 'complete') {
      el.animate([{ transform: current }, { transform: 'scaleX(1)' }], {
        duration: reduced ? 0 : 400,
        easing: 'ease-out',
        fill: 'forwards',
      })
    } else if (status === 'running' || status === 'regenerating') {
      const elapsed =
        startedAt == null ? 0 : Math.max(0, Date.now() - startedAt * 1000)
      const animation = el.animate(progressFrames, {
        duration: 60000,
        fill: 'both',
      })
      animation.currentTime = Math.min(elapsed, 60000)
      if (reduced) animation.pause()
    }
  }, [status, startedAt])
  const t = useT()
  const label = t('cover.' + status)
  const active = status !== 'failed' && status !== 'paused'
  return (
    <span
      className={cn(
        'block text-xs font-medium text-ink',
        status === 'complete' && 'mf-cover-out',
      )}
    >
      {label}
      {active && (
        <span
          role="progressbar"
          aria-label={label}
          className="mt-1.5 block h-1 overflow-hidden rounded-full bg-accent/15"
        >
          <span
            ref={bar}
            className="block h-full origin-left rounded-full bg-accent"
            style={{ transform: 'scaleX(0.05)' }}
          />
        </span>
      )}
    </span>
  )
}

function subline(dish: CardDish): string | null {
  if (dish.tags && dish.tags.length > 0)
    return dish.tags.slice(0, 3).join(' · ')
  return dish.description || null
}

/** 菜品卡片（网格视图） */
export const DishCard = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    dish: CardDish
    coverStatus?: DisplayStatus | null
    dimmed?: boolean
    priority?: boolean
    eager?: boolean
  }
>(({ dish, coverStatus, dimmed, priority, eager, className, ...props }, ref) => {
  const sub = subline(dish)
  return (
    <button
      ref={ref}
      type="button"
      className={cn(
        'mf-raised mf-pressable block w-full overflow-hidden p-0 text-left',
        dimmed && 'opacity-50',
        className,
      )}
      {...props}
    >
      <div className="relative">
        <DishThumb
          name={dish.name}
          imagePath={dish.imagePath}
          tags={dish.tags}
          priority={priority}
          eager={eager}
          sizes="(max-width: 639px) calc(46vw - 8px), (max-width: 959px) 30vw, (max-width: 1023px) 25vw, 237px"
          className="aspect-[4/3] w-full"
          emojiClassName={
            coverStatus ? '-translate-y-5 text-[32px]' : 'text-[40px]'
          }
        />
        {coverStatus === 'complete' && (
          <DishThumb
            name={dish.name}
            imagePath={null}
            tags={dish.tags}
            sizes="100vw"
            className="mf-cover-out absolute inset-0 motion-reduce:hidden"
            emojiClassName="-translate-y-5 text-[32px]"
          />
        )}
        {coverStatus && (
          <span className="absolute inset-x-3 bottom-3 rounded-xl bg-surface/90 p-1.5 text-center">
            <CoverProgress
              status={coverStatus}
              startedAt={dish.coverStartedAt}
            />
          </span>
        )}
      </div>
      <div className="relative px-3.5 py-3">
        <h3 className="truncate text-[15px] font-semibold tracking-[-0.01em] text-ink">
          {dish.name}
        </h3>
        <p className="mt-0.5 truncate text-xs text-secondary">{sub ?? ' '}</p>
      </div>
    </button>
  )
})
DishCard.displayName = 'DishCard'

/** 菜品行（列表视图，一屏十几道，适合菜多又不拍照的家庭） */
export function DishRow({
  dish,
  dimmed,
  priority,
  eager,
  onClick,
  trailing,
  subtitle,
  coverStatus,
}: {
  dish: CardDish
  dimmed?: boolean
  priority?: boolean
  eager?: boolean
  onClick?: React.MouseEventHandler<HTMLButtonElement>
  trailing?: React.ReactNode
  /** 覆盖默认副标题（默认：标签，或简介） */
  subtitle?: string
  coverStatus?: DisplayStatus | null
}) {
  const sub = subtitle ?? subline(dish)
  const body = (
    <>
      <DishThumb
        name={dish.name}
        imagePath={dish.imagePath}
        tags={dish.tags}
        priority={priority}
        eager={eager}
        sizes="48px"
        className={cn(
          'h-12 w-12 shrink-0 rounded-[14px]',
          coverStatus === 'complete' && 'mf-cover-in',
        )}
        emojiClassName="text-[24px]"
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium text-ink">
          {dish.name}
        </span>
        {coverStatus ? (
          <CoverProgress status={coverStatus} startedAt={dish.coverStartedAt} />
        ) : (
          sub && (
            <span className="mt-0.5 block truncate text-xs text-secondary">
              {sub}
            </span>
          )
        )}
      </span>
    </>
  )
  const cls = cn('mf-row mf-row-inset mf-row-dish', dimmed && 'opacity-50')
  if (trailing) {
    // 尾部有自己的按钮（如点菜按钮）时，整行不能再是 button（避免按钮嵌套）
    return (
      <div className={cls}>
        <button
          type="button"
          onClick={onClick}
          className="flex min-w-0 flex-1 items-center gap-[0.8rem] text-left"
        >
          {body}
        </button>
        {trailing}
      </div>
    )
  }
  if (!onClick) return <div className={cls}>{body}</div>
  return (
    <button type="button" onClick={onClick} className={cn(cls, 'mf-row-press')}>
      {body}
    </button>
  )
}
