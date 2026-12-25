'use client'

import { useOptimistic, useState, useTransition } from 'react'
import { Input } from '@/components/ui/input'
import {
  Plus,
  ShoppingBasket,
  Carrot,
  Leaf,
  ListPlus,
  House,
  Package,
} from 'lucide-react'
import { useLocale, useT } from '@/components/i18n-provider'
import { useToast } from '@/components/ui/toast'
import { changeShopping } from '@/lib/actions/shopping'
import { manualItem, shoppingSection } from '@/lib/shopping-rules'
import { ShoppingRow, type Row, type Change } from './shopping-row'

type OptimisticAction =
  | { action: 'add'; label: string; tempKey: string }
  | Exclude<Change, { action: 'add' }>

function reduceItems(current: Row[], change: OptimisticAction): Row[] {
  if (change.action === 'add') {
    return [...current, manualItem(change.tempKey, change.label, 'open')]
  }
  if (change.action === 'staple') {
    return current.map((row) =>
      row.name === change.name && !row.key.startsWith('manual:')
        ? { ...row, staple: change.enabled }
        : row,
    )
  }
  return current.flatMap((row) => {
    if (row.key !== change.key) return [row]
    if (row.key.startsWith('manual:') && change.action === 'hidden') return []
    return [{ ...row, state: change.action }]
  })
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
  const toast = useToast()
  const [label, setLabel] = useState('')
  const [error, setError] = useState(false)
  const [adding, setAdding] = useState(false)
  const [pending, start] = useTransition()
  const [optimisticItems, applyOptimistic] = useOptimistic(items, reduceItems)

  const failMessage = zh
    ? '保存失败，请刷新后重试'
    : 'Save failed. Refresh and retry.'

  const run = (change: Parameters<typeof changeShopping>[1]) => {
    if (change.action === 'add') {
      const trimmed = change.label.trim()
      if (!trimmed) return
      setLabel('')
      setAdding(true)
      const tempKey = 'manual:pending:' + Date.now()
      start(async () => {
        applyOptimistic({ action: 'add', label: trimmed, tempKey })
        setError(false)
        try {
          if (
            !(await changeShopping(mealId, { action: 'add', label: trimmed }))
          ) {
            setError(true)
            toast.error(failMessage)
          }
        } catch {
          setError(true)
          toast.error(failMessage)
        } finally {
          setAdding(false)
        }
      })
      return
    }
    start(async () => {
      applyOptimistic(change)
      setError(false)
      try {
        if (!(await changeShopping(mealId, change))) {
          setError(true)
          toast.error(failMessage)
        }
      } catch {
        setError(true)
        toast.error(failMessage)
      }
    })
  }

  const groups: Record<ReturnType<typeof shoppingSection>, Row[]> = {
    food: [],
    aromatics: [],
    manual: [],
    stocked: [],
    staples: [],
    hidden: [],
  }
  for (const row of optimisticItems) groups[shoppingSection(row)].push(row)
  const { food, aromatics, manual, stocked, staples, hidden } = groups
  const shown = [...food, ...aromatics, ...manual]
  const checked = shown.filter((i) => i.state === 'checked').length
  const renderRow = (item: Row) => (
    <ShoppingRow key={item.key} item={item} run={run} />
  )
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
        <p className="mb-3 text-sm text-warn">
          {zh ? '未识别食材，请手动补充：' : 'Add ingredients manually for: '}
          {missing.join(' / ')}
        </p>
      )}
      <form
        className="mb-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (label.trim() && !adding) run({ action: 'add', label })
        }}
      >
        <Input
          name="item"
          aria-label={zh ? '补充采购项' : 'Add shopping item'}
          enterKeyHint="done"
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
          disabled={adding || !label.trim()}
          className="mf-pressable flex h-11 w-11 items-center justify-center rounded-xl bg-accent-strong text-white disabled:opacity-50"
        >
          <Plus />
        </button>
      </form>
      {error && (
        <p role="alert" className="mb-2 text-sm text-danger">
          {zh ? '保存失败，请刷新后重试' : 'Save failed. Refresh and retry.'}
        </p>
      )}
      <div className="space-y-4" aria-busy={pending}>
        {!shown.length && (
          <p className="py-3 text-center text-sm text-secondary">
            {zh ? '当前没有待购项' : 'Nothing to buy right now'}
          </p>
        )}
        {[
          { title: zh ? '食材' : 'Ingredients', rows: food, Icon: Carrot },
          { title: zh ? '常用辅料' : 'Aromatics', rows: aromatics, Icon: Leaf },
          {
            title: zh ? '手动补充' : 'Added items',
            rows: manual,
            Icon: ListPlus,
          },
        ].map(
          ({ title, rows, Icon }) =>
            rows.length > 0 && (
              <section key={title} className="mf-raised px-4 py-1">
                <h2 className="flex items-center gap-2 py-3 font-semibold text-accent">
                  <Icon size={18} />
                  {title}
                  <span className="ml-auto text-sm font-normal text-secondary">
                    {rows.length}
                  </span>
                </h2>
                <div className="divide-y divide-[rgba(var(--mf-shadow)/0.1)]">
                  {rows
                    .toSorted(
                      (a, b) =>
                        Number(a.state === 'checked') -
                        Number(b.state === 'checked'),
                    )
                    .map(renderRow)}
                </div>
              </section>
            ),
        )}
        {[
          {
            title: zh ? '常备品' : 'Family staples',
            rows: staples,
            Icon: Package,
          },
          { title: zh ? '库存充足' : 'In stock', rows: stocked, Icon: House },
        ].map(
          ({ title, rows, Icon }) =>
            rows.length > 0 && (
              <details key={title} className="mf-raised group px-4">
                <summary className="cursor-pointer py-4 font-semibold text-accent">
                  <Icon size={18} className="mr-2 inline" />
                  {title} · {rows.length}
                  <span className="mt-1 block truncate text-xs font-normal text-secondary group-open:hidden">
                    {rows.map((row) => row.name).join(zh ? '、' : ', ')}
                  </span>
                </summary>
                {rows === staples && (
                  <p className="pb-2 text-xs text-secondary">
                    {zh
                      ? '检查家里是否需要补充，加入待购后才计入进度。'
                      : 'Check supplies. Only items added to the list count toward progress.'}
                  </p>
                )}
                <div className="divide-y divide-[rgba(var(--mf-shadow)/0.1)]">
                  {rows.map(renderRow)}
                </div>
              </details>
            ),
        )}
      </div>
      {hidden.length > 0 && (
        <details className="mt-5">
          <summary className="cursor-pointer text-sm text-secondary">
            {zh ? '已忽略' : 'Ignored'} · {hidden.length}
          </summary>
          {hidden.map((i) => (
            <button
              type="button"
              key={i.key}
              className="block py-2 text-sm text-accent"
              onClick={() => run({ key: i.key, action: 'auto' })}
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
