'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { DialogContent } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/segmented'
import { useT } from '@/components/i18n-provider'
import { createMeal } from '@/lib/actions/meals'

type MealType = 'breakfast' | 'lunch' | 'dinner'

const DEFAULTS: Record<MealType, { dining: string; deadline: string }> = {
  breakfast: { dining: '07:30', deadline: '07:00' },
  lunch: { dining: '12:00', deadline: '10:00' },
  dinner: { dining: '18:30', deadline: '16:00' },
}

export function CreateMealModal({
  today,
  tomorrow,
  planTomorrow = false,
  onOpenChange,
}: {
  today: string
  tomorrow: string
  planTomorrow?: boolean
  onOpenChange: (open: boolean) => void
}) {
  const router = useRouter()
  const t = useT()
  const [mealType, setMealType] = useState<MealType>('lunch')
  const [date, setDate] = useState(planTomorrow ? tomorrow : today)
  const [dining, setDining] = useState(DEFAULTS.lunch.dining)
  const [deadline, setDeadline] = useState(DEFAULTS.lunch.deadline)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  const changeType = (nextType: MealType) => {
    setMealType(nextType)
    setDining(DEFAULTS[nextType].dining)
    setDeadline(DEFAULTS[nextType].deadline)
  }

  const submit = () => {
    setError('')
    startTransition(async () => {
      try {
        const res = await createMeal({
          mealType,
          date,
          diningTime: dining,
          deadline,
        })
        if (res.ok) {
          onOpenChange(false)
          if (res.id) router.push(`/meals/${res.id}`)
          else router.refresh()
        } else {
          setError(res.error)
        }
      } catch {
        setError(t('err.saveFailed'))
      }
    })
  }

  return (
    <DialogContent title={t('create.title')}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (!pending) submit()
        }}
      >
        <fieldset className="min-w-0">
          <legend className="mb-1.5 text-sm font-medium text-secondary">
            {t('create.mealType')}
          </legend>
          <Segmented<MealType>
            value={mealType}
            onChange={changeType}
            layoutId="create-meal-type"
            options={[
              { value: 'breakfast', label: t('meal.breakfast') },
              { value: 'lunch', label: t('meal.lunch') },
              { value: 'dinner', label: t('meal.dinner') },
            ]}
          />
        </fieldset>

        <div>
          <Label htmlFor="meal-date">{t('create.date')}</Label>
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant={date === today ? 'primary' : 'trough'}
              size="sm"
              onClick={() => setDate(today)}
            >
              {t('create.today')}
            </Button>
            <Button
              type="button"
              variant={date === tomorrow ? 'primary' : 'trough'}
              size="sm"
              onClick={() => setDate(tomorrow)}
            >
              {t('create.tomorrow')}
            </Button>
            <Input
              id="meal-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="col-span-full min-w-0"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="min-w-0">
            <Label htmlFor="meal-dining">{t('create.diningTime')}</Label>
            <Input
              type="time"
              id="meal-dining"
              className="min-w-0 px-2"
              value={dining}
              onChange={(e) => setDining(e.target.value)}
            />
          </div>
          <div className="min-w-0">
            <Label htmlFor="meal-deadline">{t('create.deadline')}</Label>
            <Input
              type="time"
              id="meal-deadline"
              className="min-w-0 px-2"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
            />
          </div>
        </div>

        {error && <p className="text-sm text-danger">{error}</p>}

        <Button className="w-full" size="lg" loading={pending} type="submit">
          {t('create.submit')}
        </Button>
      </form>
    </DialogContent>
  )
}
