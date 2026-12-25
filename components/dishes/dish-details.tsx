'use client'

import { useState } from 'react'
import dynamic from 'next/dynamic'
import Image from 'next/image'
import { ZoomIn } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { useLocale, useT } from '@/components/i18n-provider'
import { DishThumb } from '@/components/dishes/dish-thumb'
import type { Dish } from '@/lib/db/schema'

const RecipePoster = dynamic(() =>
  import('./recipe-poster').then((m) => m.RecipePoster),
)
const ImageLightbox = dynamic(() =>
  import('@/components/ui/image-lightbox').then((m) => m.ImageLightbox),
)

type DetailDish = Pick<
  Dish,
  'name' | 'description' | 'instructions' | 'imagePath' | 'tags' | 'recipeCard'
>

export function DishDetails({ dish }: { dish: DetailDish }) {
  const t = useT()
  const zh = useLocale() === 'zh'
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null)
  const key = dish.imagePath?.match(
    /^dishes\/howtocook-([a-f0-9]{16})\.webp$/,
  )?.[1]
  const poster = key ? '/recipes/' + key + '.webp' : null
  const uploadSrc = dish.imagePath ? '/api/uploads/' + dish.imagePath : null
  return (
    <div className="space-y-4">
      {poster ? (
        <button
          type="button"
          onClick={() => setLightboxSrc(poster)}
          aria-label={
            (zh ? '全屏放大查看 ' : 'Zoom ') + dish.name
          }
          className="group relative block w-full overflow-hidden rounded-2xl text-left"
        >
          <Image
            src={poster}
            alt={dish.name}
            width={800}
            height={1400}
            unoptimized
            className="h-auto w-full rounded-2xl"
          />
          <span className="pointer-events-none absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-black/55 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm transition-opacity group-hover:bg-black/70">
            <ZoomIn className="h-3.5 w-3.5" />
            {zh ? '全屏缩放' : 'Zoom'}
          </span>
        </button>
      ) : dish.recipeCard ? (
        <RecipePoster
          name={dish.name}
          card={dish.recipeCard}
          imagePath={dish.imagePath}
        />
      ) : uploadSrc ? (
        <button
          type="button"
          onClick={() => setLightboxSrc(uploadSrc)}
          aria-label={(zh ? '全屏放大查看 ' : 'Zoom ') + dish.name}
          className="group relative block w-full overflow-hidden rounded-2xl text-left"
        >
          <DishThumb
            name={dish.name}
            imagePath={dish.imagePath}
            tags={dish.tags}
            sizes="(max-width: 480px) 100vw, 448px"
            className="aspect-[4/3] rounded-2xl"
            emojiClassName="text-[52px]"
          />
          <span className="pointer-events-none absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-black/55 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm">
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
