'use client'

import { useBatches } from '@/components/dishes/batches'
import Image from 'next/image'
import Link from 'next/link'
import { memo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { DishFilterBar, useDishFilter } from '@/components/dishes/dish-filter'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { useLocale } from '@/components/i18n-provider'

type Entry = { id: string; name: string; tags: string[] }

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
    <button className="text-left" onClick={() => select(index)}>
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
      <div className="mb-6 flex items-center justify-between">
        <Link href="/" className="flex items-center font-semibold text-accent">
          <ChevronLeft />
          {zh ? '家庭厨房' : 'Kitchen'}
        </Link>
        <h1 className="text-xl font-bold">{zh ? '图解菜谱' : 'Recipe book'}</h1>
        <a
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
      {!filtered.length && <p>{zh ? '未找到菜谱' : 'No recipes found'}</p>}
      <Dialog
        open={!!recipe}
        onOpenChange={(open) => {
          if (!open) setIndex(-1)
        }}
      >
        {recipe && (
          <DialogContent
            title={recipe.name}
            className="max-h-[95dvh] max-w-lg overflow-auto"
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft' && index > 0) setIndex(index - 1)
              if (event.key === 'ArrowRight' && index + 1 < filtered.length)
                setIndex(index + 1)
            }}
          >
            <a
              href={'/recipes/' + recipe.id + '.webp'}
              target="_blank"
              rel="noreferrer"
            >
              <Image
                src={'/recipes/' + recipe.id + '.webp'}
                alt={recipe.name}
                width={770}
                height={1376}
                unoptimized
                className="h-auto w-full rounded-xl"
              />
            </a>
            <div className="sticky bottom-0 flex justify-between rounded-xl bg-base p-3 text-sm">
              <button
                disabled={!index}
                className="flex disabled:opacity-30"
                onClick={() => setIndex(index - 1)}
              >
                <ChevronLeft />
                {zh ? '上一张' : 'Previous'}
              </button>
              <button onClick={() => setIndex(-1)}>
                {zh ? '关闭' : 'Close'}
              </button>
              <button
                disabled={index + 1 === filtered.length}
                className="flex disabled:opacity-30"
                onClick={() => setIndex(index + 1)}
              >
                {zh ? '下一张' : 'Next'}
                <ChevronRight />
              </button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </main>
  )
}
