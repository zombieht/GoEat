'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, RefreshCw, Lightbulb } from 'lucide-react'
import { useT } from '@/components/i18n-provider'
import { DishThumb } from '@/components/dishes/dish-thumb'
import { LazyDish, readCoverSrc } from '@/components/dishes/lazy-dish'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { addOrders } from '@/lib/actions/meals'
import type { Dish } from '@/lib/db/schema'

type Idea = Pick<Dish, 'id' | 'name' | 'imagePath' | 'tags'>

export function MealIdeas({
  ideas,
  meals,
  dishVersion,
}: {
  ideas: Idea[]
  meals: { id: string; label: string }[]
  dishVersion: string
}) {
  const t = useT()
  const router = useRouter()
  const [start, setStart] = useState(0)
  const [detail, setDetail] = useState<Idea & { coverSrc?: string }>()
  const [choice, setChoice] = useState<Idea>()
  const [pending, run] = useTransition()
  const [error, setError] = useState('')
  function choose(dish: Idea) {
    setDetail(undefined)
    setError('')
    setChoice(dish)
  }
  function order(mealId: string, dishId: string) {
    run(async () => {
      try {
        const result = await addOrders(mealId, [dishId])
        if (!result.ok) return setError(result.error)
        setChoice(undefined)
        router.push('/meals/' + mealId)
      } catch {
        setError(t('home.failed'))
      }
    })
  }
  if (!ideas.length) return null
  const group = Array.from(
    { length: Math.min(ideas.length, 4) },
    (_, i) => ideas[(start + i) % ideas.length],
  )
  return (
    <section>
      <div className="home-title">
        <h2>
          <Lightbulb />
          {t('home.ideas')}
        </h2>
        {ideas.length > 4 && (
          <button
            onClick={() => setStart(start + 4 >= ideas.length ? 0 : start + 4)}
          >
            <RefreshCw size={16} />
            {t('home.more')}
          </button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        {group.map((d) => (
          <div
            key={d.id}
            className="idea-card mf-raised min-w-0 overflow-hidden"
          >
            <button
              className="block w-full text-left"
              onClick={(event) =>
                setDetail({ ...d, coverSrc: readCoverSrc(event.currentTarget) })
              }
            >
              <DishThumb
                {...d}
                eager
                sizes="(min-width: 900px) 250px, 46vw"
                className="aspect-[1.65] w-full"
                emojiClassName="text-5xl"
              />
              <span className="block truncate py-4 pl-3 pr-12 text-sm font-semibold text-ink sm:text-[16px]">
                {d.name}
              </span>
            </button>
            <button
              className="idea-add"
              aria-label={t('picker.pickThis') + ' ' + d.name}
              onClick={() => choose(d)}
            >
              <Plus size={19} />
            </button>
          </div>
        ))}
      </div>
      {detail && (
        <LazyDish
          id={detail.id}
          name={detail.name}
          preview={detail}
          version={dishVersion}
          onClose={() => setDetail(undefined)}
          footer={() => (
            <Button className="w-full" onClick={() => choose(detail)}>
              {t('picker.pickThis')}
            </Button>
          )}
        />
      )}
      {choice && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !pending) setChoice(undefined)
          }}
        >
          <DialogContent title={t('home.choose') + ' · ' + choice.name}>
            <div className="max-h-[50dvh] space-y-2 overflow-auto">
              {meals.map((m) => (
                <Button
                  key={m.id}
                  variant="tonal"
                  className="w-full"
                  disabled={pending}
                  onClick={() => order(m.id, choice.id)}
                >
                  <span className="truncate">{m.label}</span>
                </Button>
              ))}
              {!meals.length && (
                <>
                  <p>{t('home.closed')}</p>
                  <Link className="block py-3 text-accent" href="/meals">
                    {t('home.viewAll')} →
                  </Link>
                </>
              )}
            </div>
            {error && (
              <p role="alert" className="text-danger">
                {error}
              </p>
            )}
          </DialogContent>
        </Dialog>
      )}
    </section>
  )
}
