'use client'

import { Check, Ellipsis, Plus, X } from 'lucide-react'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTrigger,
} from '@/components/ui/dialog'
import { useLocale, useT } from '@/components/i18n-provider'
import { useToast } from '@/components/ui/toast'
import type { changeShopping } from '@/lib/actions/shopping'
import type { shoppingList } from '@/lib/shopping'
import {
  purchaseHint,
  shoppingSection,
  type ShoppingState,
} from '@/lib/shopping-rules'

export type Row = ReturnType<typeof shoppingList>['rows'][number] & {
  synced?: boolean
  state: ShoppingState
}
export type Change = Parameters<typeof changeShopping>[1]

export function ShoppingRow({
  item,
  run,
}: {
  item: Row
  run: (change: Change) => void
}) {
  const zh = useLocale() === 'zh'
  const t = useT()
  const toast = useToast()
  const { key, name, state, staple, displayNeed, displayUnit } = item
  const section = shoppingSection(item)
  const stocked = section === 'stocked'
  const folded = section === 'staples'
  const manual = section === 'manual'
  const done = state === 'checked'
  const pending = key.startsWith('manual:pending:')
  const hint = purchaseHint(name, item.need, item.unit, zh)
  const exact =
    displayNeed === null ? displayUnit : displayNeed + ' ' + displayUnit
  const amount =
    stocked || item.need === 0
      ? item.displayAmount + ' ' + displayUnit
      : hint || exact
  const details = [
    !stocked &&
      item.displayAmount !== displayNeed &&
      t('shopping.row.total', {
        amount: `${item.displayAmount} ${displayUnit}`.trim(),
      }),
    hint && t('shopping.row.need', { amount: exact }),
    item.sources.join(' · '),
    item.stock.length > 0 &&
      t('shopping.row.stock', {
        stock: item.stock.map((q) => q || t('shopping.row.listed')).join(' + '),
      }),
    item.shortage && !item.stock.length && t('shopping.row.shortage'),
    item.uncertain && t('shopping.row.verify'),
  ]
    .filter(Boolean)
    .join(' · ')
  const info = (
    <span className="min-w-0 flex-1 break-words">
      <span className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 font-semibold">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className={done ? 'text-secondary line-through' : undefined}>
            {name}
          </span>
          {item.synced && done && (
            <span className="inline-flex items-center rounded-full bg-tint px-2 py-0.5 text-[11px] font-medium text-accent">
              {t('shopping.synced')}
            </span>
          )}
        </span>
        {amount && (
          <span className={`text-sm text-accent${done ? ' line-through' : ''}`}>
            {amount}
          </span>
        )}
      </span>
      {details && (
        <span className="mt-1 block text-xs leading-5 text-secondary">
          {details}
        </span>
      )}
    </span>
  )
  return (
    <div className="flex items-center gap-2 py-2">
      {folded || stocked ? (
        info
      ) : (
        <button
          type="button"
          disabled={pending}
          role="checkbox"
          aria-checked={done}
          className="flex min-h-12 min-w-0 flex-1 items-center gap-3 text-left disabled:opacity-70"
          onClick={() => {
            run({
              key,
              action: done
                ? manual || staple || item.synced
                  ? 'open'
                  : 'auto'
                : 'checked',
            })
            if (item.synced && done) toast.info(t('shopping.unsyncedHint'))
          }}
        >
          <span
            className={
              'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ' +
              (done
                ? 'border-transparent bg-accent-strong text-white'
                : 'border-accent/40')
            }
          >
            {done && <Check size={16} />}
          </span>
          {info}
        </button>
      )}
      {folded && (
        <button
          type="button"
          aria-label={t('shopping.row.buyAria', { name })}
          onClick={() => run({ key, action: 'open' })}
          className="mf-pressable flex min-h-10 shrink-0 items-center gap-1 text-sm font-semibold text-accent"
        >
          <Plus size={16} />
          {t('shopping.row.buy')}
        </button>
      )}
      {manual ? (
        <button
          type="button"
          disabled={pending}
          className="p-3 text-secondary"
          aria-label={t('shopping.row.removeAria', { name })}
          onClick={() => run({ key, action: 'hidden' })}
        >
          <X size={16} />
        </button>
      ) : (
        <Dialog>
          <DialogTrigger
            className="p-3 text-secondary"
            aria-label={t('shopping.row.manageAria', { name })}
          >
            <Ellipsis size={18} />
          </DialogTrigger>
          <DialogContent title={name} aria-describedby={undefined}>
            <p className="mb-2 text-sm text-secondary">
              {t('shopping.row.stapleDesc')}
            </p>
            <DialogClose
              className="block min-h-12 w-full text-left font-semibold text-accent"
              onClick={() => run({ action: 'staple', name, enabled: !staple })}
            >
              {t(
                staple
                  ? 'shopping.row.unmarkStaple'
                  : 'shopping.row.markStaple',
              )}
            </DialogClose>
            {staple && !folded && !stocked && !item.shortage && (
              <DialogClose
                className="block min-h-12 w-full text-left"
                onClick={() => run({ key, action: 'auto' })}
              >
                {t('shopping.row.returnStaples')}
              </DialogClose>
            )}
            {!stocked && (
              <DialogClose
                className="block min-h-12 w-full text-left text-danger"
                onClick={() => run({ key, action: 'hidden' })}
              >
                {t('shopping.row.ignoreMeal')}
              </DialogClose>
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
