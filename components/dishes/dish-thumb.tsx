import Image from 'next/image'
import { cn } from '@/lib/utils'
import { dishEmoji, dishTileHue } from '@/lib/dish-categories'

/**
 * 菜品缩略图：有图显示图；无图显示「分类 emoji + 柔和色块」。
 * 大多数家庭不会给每道菜拍照，统一的灰色碗图标一屏下来分不清谁是谁。
 */
export function DishThumb({
  name,
  imagePath,
  tags,
  sizes,
  className,
  emojiClassName,
  priority = false,
  eager = false,
}: {
  name: string
  imagePath: string | null
  tags: string[] | null
  /** next/image sizes */
  sizes: string
  className?: string
  emojiClassName?: string
  /** 首屏核心可视区（LCP 候选）设为 true，避免懒加载并提升获取优先级 */
  priority?: boolean
  /** 首屏其余可见卡片设为 true：立即加载但不抢占高优先级带宽 */
  eager?: boolean
}) {
  if (imagePath) {
    const key = imagePath.match(/^dishes\/howtocook-([a-f0-9]{16})\.webp$/)?.[1]
    const src = '/api/uploads/' + imagePath
    const loading = priority || eager ? 'eager' : 'lazy'
    return (
      <div className={cn('relative overflow-hidden bg-trough', className)}>
        {key && process.env.NODE_ENV === 'production' ? (
          // 构建时已生成两档封面，原始封面仍用于高分屏。
          // eslint-disable-next-line @next/next/no-img-element
          <img
            loading={loading}
            fetchPriority={priority ? 'high' : undefined}
            decoding="async"
            alt={name}
            src={src}
            srcSet={`/thumbnails/${key}-112.webp 112w, /thumbnails/${key}-384.webp 384w, ${src} 540w`}
            sizes={sizes}
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <Image
            src={src}
            alt={name}
            fill
            loading={loading}
            fetchPriority={priority ? 'high' : undefined}
            sizes={sizes}
            className="object-cover"
          />
        )}
      </div>
    )
  }
  const hue = dishTileHue(name)
  return (
    <div
      aria-hidden
      className={cn('mf-dish-tile flex items-center justify-center', className)}
      style={{ '--tile-h': hue } as React.CSSProperties}
    >
      <span className={cn('select-none leading-none', emojiClassName)}>
        {dishEmoji(tags, name)}
      </span>
    </div>
  )
}
