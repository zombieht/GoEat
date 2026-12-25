'use client'

import { Check, Ellipsis, Plus, X } from 'lucide-react'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTrigger,
} from '@/components/ui/dialog'
import { useLocale } from '@/components/i18n-provider'
import type { changeShopping } from '@/lib/actions/shopping'
import type { shoppingList } from '@/lib/shopping'
import {
  purchaseHint,
  shoppingSection,
  type ShoppingState,
} from '@/lib/shopping-rules'

export type Row = ReturnType<typeof shoppingList>['rows'][number] & {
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
  const amount = stocked
    ? item.displayAmount + ' ' + displayUnit
    : hint || exact
  const details = [
    !stocked &&
      item.displayAmount !== displayNeed &&
      (zh ? '共需 ' : 'Total ') + item.displayAmount + ' ' + displayUnit,
    hint && (zh ? '需购 ' : 'Need ') + exact,
    item.sources.join(' · '),
    item.stock.length > 0 &&
      (zh ? '库存 ' : 'Stock ') +
        item.stock.map((q) => q || (zh ? '有记录' : 'listed')).join(' + '),
    item.shortage &&
      !item.stock.length &&
      (zh ? '已用完或过期' : 'Empty or expired'),
    item.uncertain && (zh ? '需核对' : 'Verify'),
  ]
    .filter(Boolean)
    .join(' · ')
  const info = (
    <span className="min-w-0 flex-1 break-words">
      <span
        className={
          'flex flex-wrap items-baseline justify-between gap-x-2 font-semibold ' +
          (done ? 'text-secondary line-through' : '')
        }
      >
        <span>{name}</span>
        {amount && <span className="text-sm text-accent">{amount}</span>}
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
          onClick={() =>
            run({
              key,
              action: done ? (manual || staple ? 'open' : 'auto') : 'checked',
            })
          }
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
          aria-label={(zh ? '加入待购 ' : 'Add to list ') + name}
          onClick={() => run({ key, action: 'open' })}
          className="mf-pressable flex min-h-10 shrink-0 items-center gap-1 text-sm font-semibold text-accent"
        >
          <Plus size={16} />
          {zh ? '加入待购' : 'Buy'}
        </button>
      )}
      {manual ? (
        <button
          type="button"
          disabled={pending}
          className="p-3 text-secondary"
          aria-label={(zh ? '移除 ' : 'Remove ') + name}
          onClick={() => run({ key, action: 'hidden' })}
        >
          <X size={16} />
        </button>
      ) : (
        <Dialog>
          <DialogTrigger
            className="p-3 text-secondary"
            aria-label={(zh ? '管理 ' : 'Manage ') + name}
          >
            <Ellipsis size={18} />
          </DialogTrigger>
          <DialogContent title={name} aria-describedby={undefined}>
            <p className="mb-2 text-sm text-secondary">
              {zh
                ? '常备品设置对全家所有饭局生效，库存不足时仍会提醒购买。'
                : 'Staples apply to all family meals. Low stock still appears on the list.'}
            </p>
            <DialogClose
              className="block min-h-12 w-full text-left font-semibold text-accent"
              onClick={() => run({ action: 'staple', name, enabled: !staple })}
            >
              {staple
                ? zh
                  ? '取消家庭常备品'
                  : 'Remove from family staples'
                : zh
                  ? '设为家庭常备品'
                  : 'Mark as family staple'}
            </DialogClose>
            {staple && !folded && !stocked && !item.shortage && (
              <DialogClose
                className="block min-h-12 w-full text-left"
                onClick={() => run({ key, action: 'auto' })}
              >
                {zh ? '移回常备品' : 'Return to staples'}
              </DialogClose>
            )}
            {!stocked && (
              <DialogClose
                className="block min-h-12 w-full text-left text-danger"
                onClick={() => run({ key, action: 'hidden' })}
              >
                {zh ? '本次忽略' : 'Ignore for this meal'}
              </DialogClose>
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
