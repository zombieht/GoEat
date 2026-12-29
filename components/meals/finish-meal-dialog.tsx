'use client'

import { useState } from 'react'
import { Description } from '@radix-ui/react-dialog'
import { useT } from '@/components/i18n-provider'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import type { ConsumeSuggestion } from '@/lib/meal-pantry-consume'

export function FinishMealDialog({
  suggestions,
  pending,
  onClose,
  onFinish,
}: {
  suggestions: ConsumeSuggestion[]
  pending: boolean
  onClose: () => void
  onFinish: (items: ConsumeSuggestion[]) => void
}) {
  const t = useT()
  const [selected, setSelected] = useState(() =>
    suggestions.filter((s) => s.defaultChecked).slice(0, 50),
  )

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose()
      }}
    >
      <DialogContent
        bottomSheet
        title={t('consume.title')}
        className="flex max-h-[90dvh] flex-col"
      >
        <Description className="mb-3 text-sm text-secondary">
          {t('consume.desc')}
        </Description>
        <div className="min-h-0 space-y-2 overflow-y-auto overscroll-contain p-1">
          {suggestions.map((item) => {
            const checked = selected.includes(item)
            const unit = item.unit ?? ''
            return (
              <label
                key={item.pantryId}
                className="mf-raised flex cursor-pointer items-center gap-3 rounded-2xl p-3"
              >
                <input
                  type="checkbox"
                  className="h-5 w-5 shrink-0 accent-accent"
                  checked={checked}
                  disabled={pending || (!checked && selected.length >= 50)}
                  onChange={() =>
                    setSelected((current) =>
                      checked
                        ? current.filter((s) => s !== item)
                        : [...current, item],
                    )
                  }
                />
                <span className="min-w-0 break-words">
                  <span className="block font-semibold text-ink">
                    {item.name}
                  </span>
                  <span className="block text-xs text-secondary">
                    {item.sources.join(' · ')}
                  </span>
                  <span className="mt-1 block text-sm font-medium text-accent">
                    {item.deductAmount === null
                      ? t('consume.markEmpty')
                      : t('consume.deduct', {
                          amount: item.deductAmount + unit,
                          left: item.nextQuantity + unit,
                        })}
                  </span>
                </span>
              </label>
            )
          })}
        </div>
        <div className="mt-4 grid gap-2">
          {selected.length > 0 && (
            <Button disabled={pending} onClick={() => onFinish(selected)}>
              {t('consume.confirm', { n: selected.length })}
            </Button>
          )}
          <Button
            variant="secondary"
            disabled={pending}
            onClick={() => onFinish([])}
          >
            {t('consume.skip')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
