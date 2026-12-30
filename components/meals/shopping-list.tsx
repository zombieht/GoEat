'use client'

import { useOptimistic, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { PANTRY_LOCATIONS, normalizePantryInput } from '@/lib/pantry'
import { Input } from '@/components/ui/input'
import {
  CheckCheck,
  Copy,
  Refrigerator,
  Plus,
  ShoppingBasket,
  Carrot,
  Leaf,
  ListPlus,
  House,
  Package,
} from 'lucide-react'
import { useT } from '@/components/i18n-provider'
import { useToast } from '@/components/ui/toast'
import {
  changeShopping,
  syncShoppingToPantry,
  prepareShoppingShortcuts,
} from '@/lib/actions/shopping'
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
    const synced = change.action === 'checked' ? row.synced : undefined
    return [{ ...row, state: change.action, synced }]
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
  const t = useT()
  const toast = useToast()
  const [label, setLabel] = useState('')
  const [error, setError] = useState(false)
  const [adding, setAdding] = useState(false)
  const [pending, start] = useTransition()
  const [optimisticItems, applyOptimistic] = useOptimistic(items, reduceItems)

  const failMessage = t('shopping.saveFailed')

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
          {t('shopping.progress', {
            c: checked,
            t: shown.length,
            s: stocked.length,
          })}
        </p>
        <progress
          className="mt-3 block h-1.5 w-full accent-emerald-700"
          value={checked}
          max={shown.length || 1}
          aria-label={t('shopping.title')}
        />
      </section>
      <ShoppingShortcuts mealId={mealId} rows={shown} pending={pending} />
      <p className="mb-3 text-xs leading-5 text-secondary">
        {t('shopping.note')}
      </p>
      {missing.length > 0 && (
        <p className="mb-3 text-sm text-warn">
          {t('shopping.missing', { items: missing.join(' / ') })}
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
          aria-label={t('shopping.addLabel')}
          enterKeyHint="done"
          className="min-w-0 flex-1 text-base placeholder:text-secondary"
          maxLength={80}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder={t('shopping.addPh')}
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
          {failMessage}
        </p>
      )}
      <div className="space-y-4" aria-busy={pending}>
        {!shown.length && (
          <p className="py-3 text-center text-sm text-secondary">
            {t('shopping.empty')}
          </p>
        )}
        {[
          { title: t('shopping.sec.food'), rows: food, Icon: Carrot },
          { title: t('shopping.sec.aromatics'), rows: aromatics, Icon: Leaf },
          { title: t('shopping.sec.manual'), rows: manual, Icon: ListPlus },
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
          { title: t('shopping.sec.staples'), rows: staples, Icon: Package },
          { title: t('shopping.sec.stocked'), rows: stocked, Icon: House },
        ].map(
          ({ title, rows, Icon }) =>
            rows.length > 0 && (
              <details key={title} className="mf-raised group px-4">
                <summary className="cursor-pointer py-4 font-semibold text-accent">
                  <Icon size={18} className="mr-2 inline" />
                  {title} · {rows.length}
                  <span className="mt-1 block truncate text-xs font-normal text-secondary group-open:hidden">
                    {rows.map((row) => row.name).join(t('common.listSep'))}
                  </span>
                </summary>
                {rows === staples && (
                  <p className="pb-2 text-xs text-secondary">
                    {t('shopping.staplesHint')}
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
            {t('shopping.ignored')} · {hidden.length}
          </summary>
          {hidden.map((i) => (
            <button
              type="button"
              key={i.key}
              className="block py-2 text-sm text-accent"
              onClick={() => run({ key: i.key, action: 'auto' })}
            >
              {t('shopping.restore', { name: i.name })}
            </button>
          ))}
        </details>
      )}
    </>
  )
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // 局域网 HTTP 部署可能没有 Clipboard API。
    const field = document.createElement('textarea')
    field.value = text
    field.readOnly = true
    field.style.cssText = 'position:fixed;top:0;opacity:0'
    document.body.append(field)
    try {
      field.select()
      return document.execCommand('copy')
    } catch {
      return false
    } finally {
      field.remove()
    }
  }
}

function invalidQuantity(value: string) {
  const text = value.trim()
  return !!text && (!/^(?:\d+\.?\d*|\.\d+)$/.test(text) || Number(text) > 99_999)
}

function prepareSync({
  version,
  mode,
  drafts,
  limit,
}: NonNullable<Awaited<ReturnType<typeof prepareShoppingShortcuts>>>) {
  let count = 0
  return {
    version,
    mode,
    limit,
    drafts: drafts.map((draft) => {
      const parsed = normalizePantryInput({ ...draft, quantity: null })
      const selected =
        parsed.ok && (mode === 'checked' || draft.defaultSelected) && count < limit
      if (selected) count++
      return {
        ...draft,
        quantity: String(draft.quantity ?? ''),
        unit: draft.unit ?? '',
        selected,
        error: parsed.ok ? null : parsed.error,
      }
    }),
  }
}

function ShoppingShortcuts({
  mealId,
  rows,
  pending,
}: {
  mealId: string
  rows: Row[]
  pending: boolean
}) {
  const t = useT()
  const toast = useToast()
  const router = useRouter()
  const [sync, setSync] = useState<ReturnType<typeof prepareSync> | null>(null)
  const [saving, startSave] = useTransition()
  const [fallbackText, setFallbackText] = useState('')
  const [loading, startLoad] = useTransition()
  const selected = sync?.drafts.filter((draft) => draft.selected) ?? []
  const invalid = selected.some((draft) => invalidQuantity(draft.quantity))
  const buyAll = rows.some((row) => row.state !== 'checked')
  const checkedCount = rows.filter(
    (row) => row.state === 'checked' && !row.synced,
  ).length

  function prepare(action: 'copy' | 'all' | 'checked') {
    startLoad(async () => {
      try {
        const data = await prepareShoppingShortcuts(
          mealId,
          action === 'checked' ? 'checked' : 'all',
        )
        if (!data) {
          toast.error(t('shopping.saveFailed'))
        } else if (action === 'copy') {
          if (!data.text) toast.info(t('shopping.copyEmpty'))
          else if (await copyText(data.text))
            toast.success(t('shopping.copied'))
          else setFallbackText(data.text)
        } else if (data.drafts.length) {
          setSync(prepareSync(data))
        } else {
          toast.info(t('shopping.empty'))
          router.refresh()
        }
      } catch {
        toast.error(t('shopping.saveFailed'))
      }
    })
  }

  function save(onlyCheck: boolean) {
    if (!sync || saving || (!onlyCheck && invalid)) return
    const { mode, version } = sync
    const items = onlyCheck
      ? []
      : selected.map(({ key, location, quantity, unit }) => ({
          key,
          location,
          quantity: quantity.trim() ? Number(quantity) : null,
          unit: unit.trim() || null,
        }))
    startSave(async () => {
      try {
        const result = await syncShoppingToPantry(mealId, {
          mode,
          version,
          items,
        })
        if (!result.ok) {
          if (result.error === 'shopping.stale') {
            setSync(null)
            router.refresh()
            toast.error(t('shopping.stale'))
          } else toast.error(t('shopping.saveFailed'))
          return
        }
        setSync(null)
        router.refresh()
        toast.success(
          onlyCheck
            ? t('shopping.checkAllDone')
            : t('shopping.syncDone', { n: result.synced }),
        )
      } catch {
        toast.error(t('shopping.saveFailed'))
      }
    })
  }

  return (
    <div className="mb-4 flex flex-wrap gap-2">
      <Button
        variant="secondary"
        className="grow px-3"
        disabled={pending || loading || !buyAll}
        onClick={() => prepare('copy')}
      >
        <Copy size={17} />
        {t('shopping.copyList')}
      </Button>
      <Dialog open={!!fallbackText} onOpenChange={() => setFallbackText('')}>
        <DialogContent
          title={t('shopping.copyList')}
          aria-describedby={undefined}
        >
          <textarea
            readOnly
            rows={8}
            className="mf-trough w-full rounded-xl p-3"
            aria-label={t('shopping.copyList')}
            value={fallbackText}
            onFocus={(event) => event.currentTarget.select()}
          />
        </DialogContent>
      </Dialog>
      {checkedCount > 0 && (
        <Button
          variant="secondary"
          className="grow px-3"
          disabled={pending || loading || saving}
          onClick={() => prepare('checked')}
        >
          <Refrigerator size={18} />
          {t('shopping.syncChecked')} ({checkedCount})
        </Button>
      )}
      {buyAll && (
        <Button
          className="grow px-3"
          disabled={pending || loading || saving}
          onClick={() => prepare('all')}
        >
          <CheckCheck size={18} />
          {t('shopping.buyAll')}
        </Button>
      )}
      <Dialog
        open={!!sync}
        onOpenChange={(open) => {
          if (!open && !saving) setSync(null)
        }}
      >
        {sync && (
          <DialogContent
            title={t('shopping.syncTitle')}
            aria-describedby="shopping-sync-desc"
            className="flex max-h-[90dvh] flex-col"
          >
            <p
              id="shopping-sync-desc"
              className="mb-3 text-sm leading-5 text-secondary"
            >
              {sync.mode === 'all'
                ? t('shopping.allHint')
                : t('shopping.syncDesc')}
              {sync.drafts.length > sync.limit &&
                ` (${selected.length}/${sync.limit})`}
            </p>
            <div className="min-h-0 divide-y divide-[rgba(var(--mf-shadow)/0.1)] overflow-y-auto">
              {sync.drafts.map((draft) => {
                const showError = draft.selected && invalidQuantity(draft.quantity)
                const update = (
                  patch: Partial<
                    Pick<typeof draft, 'selected' | 'location' | 'quantity' | 'unit'>
                  >,
                ) =>
                  setSync({
                    ...sync,
                    drafts: sync.drafts.map((item) =>
                      item.key === draft.key ? { ...item, ...patch } : item,
                    ),
                  })
                return (
                  <div key={draft.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 py-1.5">
                    <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2">
                      <input
                        type="checkbox"
                        className="size-5 shrink-0 accent-emerald-700"
                        checked={draft.selected}
                        disabled={
                          saving ||
                          !!draft.error ||
                          (!draft.selected && selected.length >= sync.limit)
                        }
                        onChange={(event) =>
                          update({ selected: event.target.checked })
                        }
                      />
                      <span className="min-w-0 flex-1 break-words font-semibold">
                        {draft.name}
                        {draft.error && (
                          <span className="block text-xs text-danger">
                            {t(`pantry.err.${draft.error}`)}
                          </span>
                        )}
                      </span>
                    </label>
                    <Button
                      variant="tonal"
                      size="sm"
                      className="px-3"
                      disabled={saving || !!draft.error}
                      aria-label={`${draft.name} ${t('pantry.location')} ${t(`pantry.loc.${draft.location}`)}`}
                      onClick={() =>
                        update({
                          location:
                            PANTRY_LOCATIONS[
                              (PANTRY_LOCATIONS.indexOf(draft.location) + 1) %
                                PANTRY_LOCATIONS.length
                            ],
                        })
                      }
                    >
                      {t(`pantry.loc.${draft.location}`)}
                    </Button>
                    <div className="col-span-2 flex gap-2 pb-1 pl-7 pr-1">
                      <Input
                        className="h-9 min-w-0 flex-1 px-3"
                        aria-label={`${draft.name} ${t('pantry.quantity')}`}
                        aria-invalid={showError}
                        placeholder={t('shopping.noQuantity')}
                        inputMode="decimal"
                        disabled={saving || !draft.selected}
                        value={draft.quantity}
                        onChange={(event) => update({ quantity: event.target.value })}
                      />
                      <Input
                        className="h-9 w-24 min-w-0 px-3"
                        aria-label={`${draft.name} ${t('pantry.unit')}`}
                        placeholder={t('pantry.unit')}
                        maxLength={10}
                        disabled={saving || !draft.selected}
                        value={draft.unit}
                        onChange={(event) => update({ unit: event.target.value })}
                      />
                    </div>
                    {showError && (
                      <p role="alert" className="col-span-2 pl-7 text-xs text-danger">
                        {t('shopping.invalidQuantity')}
                      </p>
                    )}
                  </div>
                )
              })}
            </div>
            <Button
              className="mt-4 shrink-0"
              loading={saving}
              disabled={!selected.length || invalid}
              onClick={() => save(false)}
            >
              {t('shopping.syncConfirm', { n: selected.length })}
            </Button>
            {sync.mode === 'all' && (
              <Button
                className="mt-2 shrink-0"
                variant="secondary"
                disabled={saving}
                onClick={() => save(true)}
              >
                {t('shopping.syncOnlyCheck')}
              </Button>
            )}
          </DialogContent>
        )}
      </Dialog>
    </div>
  )
}
