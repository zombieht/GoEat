import * as React from 'react'
import { useT } from '@/components/i18n-provider'
import type { CoverStatus } from '@/lib/dish-list'
import { cn } from '@/lib/utils'
import { DishThumb } from '@/components/dishes/dish-thumb'
import type { Dish } from '@/lib/db/schema'

type CardDish = Pick<Dish, 'name' | 'description' | 'imagePath' | 'tags'>

function CoverProgress({ status }: { status: CoverStatus }) {
  const t = useT()
  const label = t('cover.' + status)
  const active = status !== 'failed' && status !== 'paused'
  return (
    <span className="block text-xs font-medium text-ink">
      {label}
      {active && (
        <span
          role="progressbar"
          aria-label={label}
          className="mt-1.5 block h-1 overflow-hidden rounded-full bg-accent/15"
        >
          <span className="mf-cover-progress block h-full w-2/5 rounded-full bg-accent" />
        </span>
      )}
    </span>
  )
}

function subline(dish: CardDish): string | null {
  if (dish.tags && dish.tags.length > 0) return dish.tags.slice(0, 3).join(' · ')
  return dish.description || null
}

/** 菜品卡片（网格视图） */
export const DishCard = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    dish: CardDish & { coverStatus?: CoverStatus | null }
    dimmed?: boolean
    priority?: boolean
  }
>(({ dish, dimmed, priority, className, ...props }, ref) => {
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
          sizes="(max-width: 639px) calc(46vw - 8px), (max-width: 959px) 30vw, (max-width: 1023px) 25vw, 237px"
          className="aspect-[4/3] w-full"
          emojiClassName={dish.coverStatus ? '-translate-y-5 text-[32px]' : 'text-[40px]'}
        />
        {dish.coverStatus && !dish.imagePath && (
          <span className="absolute inset-x-3 bottom-3 text-center">
            <CoverProgress status={dish.coverStatus} />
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
  onClick,
  trailing,
  subtitle,
  coverStatus,
}: {
  dish: CardDish
  dimmed?: boolean
  priority?: boolean
  onClick?: () => void
  trailing?: React.ReactNode
  /** 覆盖默认副标题（默认：标签，或简介） */
  subtitle?: string
  coverStatus?: CoverStatus | null
}) {
  const sub = subtitle ?? subline(dish)
  const body = (
    <>
      <DishThumb
        name={dish.name}
        imagePath={dish.imagePath}
        tags={dish.tags}
        priority={priority}
        sizes="48px"
        className="h-12 w-12 shrink-0 rounded-[14px]"
        emojiClassName="text-[24px]"
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium text-ink">
          {dish.name}
        </span>
        {coverStatus && !dish.imagePath ? (
          <CoverProgress status={coverStatus} />
        ) : sub && (
          <span className="mt-0.5 block truncate text-xs text-secondary">
            {sub}
          </span>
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
