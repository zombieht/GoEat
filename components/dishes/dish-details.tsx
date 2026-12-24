'use client'

import dynamic from 'next/dynamic'
import Image from 'next/image'
import { Badge } from '@/components/ui/badge'
import { useT } from '@/components/i18n-provider'
import { DishThumb } from '@/components/dishes/dish-thumb'
import type { Dish } from '@/lib/db/schema'

const RecipePoster = dynamic(() =>
  import('./recipe-poster').then((m) => m.RecipePoster),
)

type DetailDish = Pick<
  Dish,
  'name' | 'description' | 'instructions' | 'imagePath' | 'tags' | 'recipeCard'
>

export function DishDetails({ dish }: { dish: DetailDish }) {
  const t = useT()
  const key = dish.imagePath?.match(
    /^dishes\/howtocook-([a-f0-9]{16})\.webp$/,
  )?.[1]
  const poster = key ? '/recipes/' + key + '.webp' : null
  return (
    <div className="space-y-4">
      {poster ? (
        <a className="block" href={poster} target="_blank" rel="noreferrer">
          <Image
            src={poster}
            alt={dish.name}
            width={800}
            height={1400}
            unoptimized
            className="h-auto w-full rounded-2xl"
          />
        </a>
      ) : dish.recipeCard ? (
        <RecipePoster
          name={dish.name}
          card={dish.recipeCard}
          imagePath={dish.imagePath}
        />
      ) : (
        <DishThumb
          name={dish.name}
          imagePath={dish.imagePath}
          tags={dish.tags}
          sizes="(max-width: 480px) 100vw, 448px"
          className={
            dish.imagePath ? 'aspect-[4/3] rounded-2xl' : 'h-28 rounded-2xl'
          }
          emojiClassName="text-[52px]"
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
