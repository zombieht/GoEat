'use client'

import { Suspense, useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { ZoomIn } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { useLocale, useT } from '@/components/i18n-provider'
import { DishThumb } from '@/components/dishes/dish-thumb'
import type { Dish } from '@/lib/db/schema'

const RecipePoster = dynamic(() =>
  import('./recipe-poster').then((m) => m.RecipePoster),
)
const ImageLightbox = dynamic(
  () => import('@/components/ui/image-lightbox').then((m) => m.ImageLightbox),
  { loading: () => null },
)

export type DetailDish = Pick<
  Dish,
  'name' | 'description' | 'instructions' | 'imagePath' | 'tags' | 'recipeCard'
>

function PosterPreview({ coverSrc }: { coverSrc?: string }) {
  return (
    <span
      aria-hidden="true"
      className="absolute inset-0 space-y-4 bg-surface p-4"
    >
      {coverSrc ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={coverSrc} alt="" className="aspect-[4/3] w-full rounded-xl object-cover" />
      ) : (
        <span className="block aspect-[4/3] rounded-xl bg-trough" />
      )}
      <span className="block h-5 w-1/2 rounded-full bg-trough" />
      <span className="block h-3 rounded-full bg-trough" />
      <span className="block h-3 w-4/5 rounded-full bg-trough" />
    </span>
  )
}

/**
 * 渐进式图解长图：
 * 弹窗入场动画期间先显示轻量 384w 缩略图，避免 Safari/WebKit 在动画中途同步解码
 * 893×1600 高清大图导致掉帧；待入场动画落定后在后台离屏解码高清原图并无缝切换。
 */
function ProgressivePoster({
  posterKey,
  coverSrc,
  alt,
  onOpen,
}: {
  posterKey: string
  coverSrc?: string
  alt: string
  onOpen: (src: string) => void
}) {
  const zh = useLocale() === 'zh'
  const fullSrc = '/recipes/' + posterKey + '.webp'
  const previewSrc =
    process.env.NODE_ENV === 'production'
      ? '/thumbnails/' + posterKey + '-poster.webp'
      : fullSrc
  const [posterVisible, setPosterVisible] = useState(false)
  const [readySrc, setReadySrc] = useState<string | null>(null)

  useEffect(() => {
    if (previewSrc === fullSrc) return
    let cancelled = false
    let loader: HTMLImageElement | null = null
    const timer = setTimeout(() => {
      const img = new window.Image()
      loader = img
      img.decoding = 'async'
      img.src = fullSrc
      const finish = () => {
        if (!cancelled) setReadySrc(fullSrc)
      }
      if (typeof img.decode === 'function') {
        img.decode().then(finish).catch(() => {
          img.onload = finish
        })
      } else {
        img.onload = finish
      }
    }, 240)
    return () => {
      cancelled = true
      clearTimeout(timer)
      if (loader) {
        loader.onload = null
        loader.onerror = null
        loader.src = ''
        loader = null
      }
    }
  }, [fullSrc, previewSrc])

  const activeSrc = readySrc === fullSrc ? fullSrc : previewSrc

  return (
    <button
      type="button"
      onClick={() => onOpen(fullSrc)}
      aria-label={(zh ? '全屏放大查看 ' : 'Zoom ') + alt}
      className="group relative block aspect-[770/1376] w-full overflow-hidden rounded-2xl bg-trough text-left"
    >
      {!posterVisible && <PosterPreview coverSrc={coverSrc} />}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={activeSrc}
        fetchPriority="high"
        onLoad={async ({ currentTarget }) => {
          const src = currentTarget.currentSrc
          // WebKit 可能在异步解码完成前触发 load。
          await currentTarget.decode?.().catch(() => {})
          if (currentTarget.currentSrc === src && currentTarget.naturalWidth) {
            setPosterVisible(true)
          }
        }}
        alt={alt}
        width={770}
        height={1376}
        decoding="async"
        className="h-full w-full rounded-2xl object-cover"
        style={{ opacity: posterVisible ? 1 : 0 }}
      />
      <span className="pointer-events-none absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-1 text-xs font-medium text-white transition-colors group-hover:bg-black/80">
        <ZoomIn className="h-3.5 w-3.5" />
        {zh ? '全屏缩放' : 'Zoom'}
      </span>
    </button>
  )
}

export function DishDetails({
  dish,
  coverSrc,
  loadingDetails = false,
}: {
  dish: DetailDish
  coverSrc?: string
  /** 仅当使用列表预览直出、完整做法仍在后台加载时为 true */
  loadingDetails?: boolean
}) {
  const t = useT()
  const zh = useLocale() === 'zh'
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null)
  const key = dish.imagePath?.match(
    /^dishes\/howtocook-([a-f0-9]{16})\.webp$/,
  )?.[1]
  const uploadSrc = dish.imagePath ? '/api/uploads/' + dish.imagePath : null
  return (
    <div className="space-y-4">
      {key ? (
        <ProgressivePoster
          key={key}
          posterKey={key}
          coverSrc={coverSrc}
          alt={dish.name}
          onOpen={setLightboxSrc}
        />
      ) : dish.recipeCard ? (
        <Suspense
          fallback={
            <div className="relative aspect-[770/1376] overflow-hidden rounded-2xl">
              <PosterPreview coverSrc={coverSrc} />
            </div>
          }
        >
          <RecipePoster
            name={dish.name}
            card={dish.recipeCard}
            imagePath={dish.imagePath}
          />
        </Suspense>
      ) : uploadSrc ? (
        <button
          type="button"
          onClick={() => setLightboxSrc(uploadSrc)}
          aria-label={(zh ? '全屏放大查看 ' : 'Zoom ') + dish.name}
          className="group relative block w-full overflow-hidden rounded-2xl text-left"
        >
          {coverSrc && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={coverSrc} alt="" className="absolute inset-0 h-full w-full object-cover" />
          )}
          <DishThumb
            name={dish.name}
            imagePath={dish.imagePath}
            tags={dish.tags}
            priority
            sizes="(max-width: 480px) 100vw, 448px"
            className={coverSrc ? 'aspect-[4/3] bg-transparent' : 'aspect-[4/3] rounded-2xl'}
            emojiClassName="text-[52px]"
          />
          <span className="pointer-events-none absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-1 text-xs font-medium text-white">
            <ZoomIn className="h-3.5 w-3.5" />
            {zh ? '查看大图' : 'View'}
          </span>
        </button>
      ) : (
        <DishThumb
          name={dish.name}
          imagePath={dish.imagePath}
          tags={dish.tags}
          sizes="(max-width: 480px) 100vw, 448px"
          className="h-28 rounded-2xl"
          emojiClassName="text-[52px]"
        />
      )}

      {lightboxSrc && (
        <ImageLightbox
          src={lightboxSrc}
          alt={dish.name}
          title={dish.name}
          onClose={() => setLightboxSrc(null)}
        />
      )}

      {dish.tags && dish.tags.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {dish.tags.map((tag) => (
            <Badge key={tag}>{tag}</Badge>
          ))}
        </div>
      )}

      {dish.description && (
        <div>
          <h3 className="mb-1 text-sm font-semibold text-ink">
            {t('dishform.note')}
          </h3>
          <p className="whitespace-pre-wrap text-sm text-secondary">
            {dish.description}
          </p>
        </div>
      )}

      {!dish.recipeCard &&
        (dish.instructions ? (
          <div>
            <h3 className="mb-1 text-sm font-semibold text-ink">
              {t('dishform.instructions')}
            </h3>
            <p className="whitespace-pre-wrap text-[15px] leading-7 text-ink">
              {dish.instructions}
            </p>
          </div>
        ) : loadingDetails ? (
          !key && (
            <div
              role="status"
              aria-busy="true"
              className="space-y-2 py-1 motion-safe:animate-pulse"
            >
              <span className="sr-only">
                {zh ? '正在加载做法…' : 'Loading instructions…'}
              </span>
              <div className="h-4 w-2/3 rounded-full bg-trough" />
              <div className="h-4 w-full rounded-full bg-trough" />
            </div>
          )
        ) : (
          !dish.description && (
            <p className="text-sm text-secondary">
              {t('dishdetail.empty')}
            </p>
          )
        ))}
    </div>
  )
}
