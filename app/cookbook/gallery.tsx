'use client'

import { useBatches } from '@/components/dishes/batches'
import dynamic from 'next/dynamic'
import Image from 'next/image'
import Link from 'next/link'
import { memo, useState } from 'react'
import { ChevronLeft } from 'lucide-react'
import {
  DishFilterBar,
  NoMatch,
  useDishFilter,
} from '@/components/dishes/dish-filter'
import { useLocale } from '@/components/i18n-provider'

const ImageLightbox = dynamic(
  () => import('@/components/ui/image-lightbox').then((m) => m.ImageLightbox),
  { loading: () => null },
)

type Entry = { id: string; name: string; description: string; tags: string[] }

const RecipeTile = memo(function RecipeTile({
  item,
  index,
  priority,
  select,
}: {
  item: Entry
  index: number
  priority: boolean
  select: (index: number) => void
}) {
  return (
    <button type="button" className="text-left" onClick={() => select(index)}>
      <Image
        src={
          process.env.NODE_ENV === 'production'
            ? '/thumbnails/' + item.id + '-poster.webp'
            : '/recipes/' + item.id + '.webp'
        }
        unoptimized={process.env.NODE_ENV === 'production'}
        priority={priority}
        alt={item.name}
        width={770}
        height={1376}
        className="mb-2 h-auto w-full rounded-xl shadow-sm"
        sizes="(max-width: 640px) 46vw, (max-width: 1024px) 30vw, 215px"
      />
      <strong>{item.name}</strong>
    </button>
  )
})

export function Gallery({ entries }: { entries: Entry[] }) {
  const zh = useLocale() === 'zh'
  const { query, setQuery, tag, setTag, tags, filtered } =
    useDishFilter(entries)
  const { visible, more } = useBatches(filtered, query, tag)
  const [index, setIndex] = useState(-1)
  const recipe = filtered[index]
  return (
    <main className="mx-auto max-w-6xl px-5 py-6">
      <div className="mb-6 flex items-center justify-between gap-2">
        <Link href="/" className="flex items-center font-semibold text-accent">
          <ChevronLeft />
          {zh ? '家庭厨房' : 'Kitchen'}
        </Link>
        <h1 className="text-xl font-bold">{zh ? '图解菜谱' : 'Recipe book'}</h1>
        <a
          target="_blank"
          rel="noopener noreferrer"
          href="https://king-jingxiang.github.io/HowToCook/"
          className="text-sm text-secondary"
        >
          HowToCook
        </a>
      </div>
      <DishFilterBar
        query={query}
        onQuery={setQuery}
        tag={tag}
        onTag={setTag}
        tags={tags}
        total={entries.length}
      />
      <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {visible.map((item, i) => (
          <RecipeTile
            key={item.id}
            item={item}
            index={i}
            priority={i < 5}
            select={setIndex}
          />
        ))}
      </div>
      {more}
      {!filtered.length && (
        <NoMatch
          tag={query.trim() ? null : tag}
          onBroaden={query.trim() && tag ? () => setTag(null) : undefined}
          onReset={() => {
            setQuery('')
            setTag(null)
          }}
        />
      )}
      {recipe && (
        <ImageLightbox
          src={'/recipes/' + recipe.id + '.webp'}
          alt={recipe.name}
          title={recipe.name}
          counter={`${index + 1} / ${filtered.length}`}
          hasPrev={index > 0}
          hasNext={index + 1 < filtered.length}
          onPrev={() => setIndex((i) => Math.max(0, i - 1))}
          onNext={() => setIndex((i) => Math.min(filtered.length - 1, i + 1))}
          onClose={() => setIndex(-1)}
        />
      )}
    </main>
  )
}
