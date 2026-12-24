'use client'

import { useState, useTransition } from 'react'
import { Input } from '@/components/ui/input'
import { Check, Plus, ShoppingBasket, X } from 'lucide-react'
import { useLocale, useT } from '@/components/i18n-provider'
import { changeShopping } from '@/lib/actions/shopping'
import type { shoppingList } from '@/lib/shopping'

type Row = ReturnType<typeof shoppingList>['rows'][number] & {
  state: 'open' | 'checked' | 'hidden'
}

export function ShoppingList({
  mealId,
  items,
  missing,
}: {
  mealId: string
  items: Row[]
  missing: string[]
}) {
  const zh = useLocale() === 'zh'
  const t = useT()
  const [label, setLabel] = useState('')
  const [error, setError] = useState(false)
  const [pending, start] = useTransition()
  const run = (change: Parameters<typeof changeShopping>[1]) =>
    start(async () => {
      setError(false)
      try {
        if (!(await changeShopping(mealId, change))) return setError(true)
        if (change.action === 'add') setLabel('')
      } catch {
        setError(true)
      }
    })
  const shown = items.filter((i) => i.state !== 'hidden' && i.need !== 0)
  const checked = shown.filter((i) => i.state === 'checked').length
  const hidden = items.filter((i) => i.state === 'hidden')
  const stocked = items.filter((i) => i.need === 0 && i.state !== 'hidden')
  return (
    <>
      <section className="mf-tonal mb-4 p-5">
        <h1 className="flex items-center gap-2 text-xl font-bold text-accent">
          <ShoppingBasket />
          {t('shopping.title')}
        </h1>
        <p className="mt-2 text-sm">
          {zh
            ? `已买 ${checked} / ${shown.length} 项 · 库存充足 ${stocked.length} 项`
            : `${checked} / ${shown.length} bought · ${stocked.length} in stock`}
        </p>
        <progress
          className="mt-3 block h-1.5 w-full accent-emerald-700"
          value={checked}
          max={shown.length || 1}
          aria-label={t('shopping.title')}
        />
      </section>
      <p className="mb-3 text-xs leading-5 text-secondary">
        {zh
          ? '每道菜只按一份原方估算，已扣除同单位或可换算的库存。请核对用量，勾选只同步采购进度。'
          : 'Each dish counts once, with matching stock deducted. Verify amounts. Checking only updates this list.'}
      </p>
      {missing.length > 0 && (
        <p className="mb-3 text-sm text-amber-700">
          {zh ? '未识别食材，请手动补充：' : 'Add ingredients manually for: '}
          {missing.join(' / ')}
        </p>
      )}
      <form
        className="mb-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (label.trim() && !pending) run({ action: 'add', label })
        }}
      >
        <Input
          name="item"
          aria-label={zh ? '补充采购项' : 'Add shopping item'}
          enterKeyHint="done"
          disabled={pending}
          className="min-w-0 flex-1 text-base placeholder:text-secondary"
          maxLength={80}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder={
            zh ? '补充采购项，如牛奶 2 盒' : 'Add an item, e.g. milk × 2'
          }
        />
        <button
          type="submit"
          aria-label={t('common.add')}
          disabled={pending || !label.trim()}
          className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent-strong text-white disabled:opacity-50"
        >
          <Plus />
        </button>
      </form>
      {error && (
        <p role="alert" className="text-danger">
          {zh ? '保存失败，请刷新后重试' : 'Save failed. Refresh and retry.'}
        </p>
      )}
      <div
        className="mf-raised divide-y divide-black/5 px-3"
        aria-busy={pending}
      >
        {!shown.length && (
          <p className="py-6 text-center text-sm text-secondary">
            {zh
              ? '暂无待购食材，点菜后会自动整理'
              : 'No groceries needed yet. Order dishes to build a list.'}
          </p>
        )}
        {shown
          .toSorted(
            (a, b) =>
              Number(a.state === 'checked') - Number(b.state === 'checked'),
          )
          .map((i) => {
            const done = i.state === 'checked'
            return (
              <div key={i.key} className="flex items-center gap-2 py-1">
                <button
                  disabled={pending}
                  className="flex min-h-12 min-w-0 flex-1 items-center gap-3 py-2 text-left"
                  role="checkbox"
                  aria-checked={done}
                  onClick={() =>
                    run({ key: i.key, action: done ? 'open' : 'checked' })
                  }
                >
                  <span
                    className={
                      'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ' +
                      (done
                        ? 'bg-accent-strong text-white'
                        : 'border-accent/40')
                    }
                  >
                    {done && <Check size={16} />}
                  </span>
                  <span className="min-w-0 flex-1 break-words">
                    <span
                      className={
                        'flex justify-between gap-2 font-semibold ' +
                        (done ? 'text-secondary line-through' : '')
                      }
                    >
                      {i.name}
                      {i.need !== null && (
                        <span className="text-accent">
                          {i.need}
                          {i.unit}
                        </span>
                      )}
                    </span>
                    {i.sources.length > 0 && (
                      <span className="mt-1 block text-xs leading-5 text-secondary">
                        {i.sources.join(' · ')}
                        {i.stock.length > 0 &&
                          ' · ' +
                            (zh ? '库存 ' : 'Stock ') +
                            i.stock
                              .map((q) => q || (zh ? '有记录' : 'listed'))
                              .join(' + ')}
                        {i.uncertain && ' · ' + (zh ? '需核对' : 'Verify')}
                      </span>
                    )}
                  </span>
                </button>
                <button
                  disabled={pending}
                  className="p-2 text-secondary"
                  aria-label={(zh ? '移除 ' : 'Remove ') + i.name}
                  onClick={() => run({ key: i.key, action: 'hidden' })}
                >
                  <X size={16} />
                </button>
              </div>
            )
          })}
      </div>
      {stocked.length > 0 && (
        <details className="mt-5">
          <summary className="cursor-pointer text-sm text-accent">
            {zh ? '库存充足' : 'In stock'} · {stocked.length}
          </summary>
          {stocked.map((i) => (
            <p className="py-1 text-sm" key={i.key}>
              {i.name} · {i.amount}
              {i.unit} / {zh ? '库存' : 'Stock'} {i.stock.join(' + ')}
            </p>
          ))}
        </details>
      )}
      {hidden.length > 0 && (
        <details className="mt-5">
          <summary className="cursor-pointer text-sm text-secondary">
            {zh ? '已忽略' : 'Ignored'} · {hidden.length}
          </summary>
          {hidden.map((i) => (
            <button
              disabled={pending}
              key={i.key}
              className="block py-2 text-sm text-accent"
              onClick={() => run({ key: i.key, action: 'open' })}
            >
              {zh ? '恢复 ' : 'Restore '}
              {i.name}
            </button>
          ))}
        </details>
      )}
    </>
  )
}
