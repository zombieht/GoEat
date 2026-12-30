'use client'

import { useId, useState } from 'react'
import { BookOpen, NotebookPen, Refrigerator, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { List } from '@/components/ui/list'
import { DishThumb } from '@/components/dishes/dish-thumb'
import { LazyDish } from '@/components/dishes/lazy-dish'
import { useToast } from '@/components/ui/toast'
import { toggleNoteTag } from '@/lib/order-groups'
import { useT } from '@/components/i18n-provider'

export type OrderedDish = {
  dishId: string
  name: string
  image: string | null
  tags: string[] | null
  description: string | null
  hasInstructions: boolean
  who: string
  myNote?: string
  hasOthers: boolean
  /** 家里库存里用得上的（如「鸡蛋 6 个」） */
  pantry: string[]
}

/**
 * 「大家点了什么」：掌勺人的要做清单。点一行看简介和做法，
 * 并提示家里库存里有哪些用得上（备菜时心里有数）。
 */
export function OrderedDishes({
  groups,
  mine,
  canRemoveAll,
  dishVersion,
  onRemove,
  onNote,
}: {
  groups: OrderedDish[]
  mine: Record<string, number>
  canRemoveAll: boolean
  dishVersion: string
  onNote?: (dishId: string, note: string) => Promise<boolean>
  onRemove?: (dishId: string, scope: 'mine' | 'all') => Promise<boolean>
}) {
  const [removing, setRemoving] = useState<string[]>([])
  const [failed, setFailed] = useState(false)
  const t = useT()
  const toast = useToast()
  const [open, setOpen] = useState<(OrderedDish & { coverSrc?: string }) | null>(
    null,
  )
  const [targetId, setTargetId] = useState<string | null>(null)
  const target =
    canRemoveAll && onRemove
      ? groups.find((g) => g.dishId === targetId && g.hasOthers)
      : undefined
  const [editor, setEditor] = useState<{ id: string; note: string } | null>(
    null,
  )
  const [saving, setSaving] = useState(false)
  const [noteFailed, setNoteFailed] = useState(false)
  const descriptionId = useId()
  const editing =
    editor && onNote && mine[editor.id] > 0
      ? groups.find((g) => g.dishId === editor.id)
      : undefined
  // 他端取消点菜或关闭饭局后，丢弃草稿，重新点菜时不恢复旧弹窗。
  if (editor && !editing) setEditor(null)
  const sep = t('common.listSep')

  async function saveNote() {
    if (!editor || !onNote || saving) return
    setSaving(true)
    try {
      if (await onNote(editor.id, editor.note)) {
        setEditor(null)
        toast.success(t('common.saved'))
      } else {
        setNoteFailed(true)
      }
    } catch {
      setNoteFailed(true)
    } finally {
      setSaving(false)
    }
  }

  function removeLabel(dish: OrderedDish) {
    return canRemoveAll && dish.hasOthers
      ? t('detail.removeDish', { name: dish.name })
      : t('picker.unpick') + ' ' + dish.name
  }

  async function remove(dishId: string, scope: 'mine' | 'all') {
    setTargetId(null)
    if (!onRemove) return
    setFailed(false)
    setRemoving((ids) => [...ids, dishId])
    try {
      if (!(await onRemove(dishId, scope))) setFailed(true)
    } finally {
      setRemoving((ids) => ids.filter((id) => id !== dishId))
    }
  }

  return (
    <>
      {failed && (
        <p role="alert" className="mb-2 text-sm text-danger">
          {t('home.failed')}
        </p>
      )}
      <List>
        {groups.map((g) => (
          <div key={g.dishId} className="mf-row mf-row-inset mf-row-dish">
            <button
              type="button"
              className="mf-row-press flex min-w-0 flex-1 items-center gap-[0.8rem] text-left"
              onClick={(event) => {
                const img = event.currentTarget.querySelector('img')
                setOpen({ ...g, coverSrc: img?.naturalWidth ? img.currentSrc : undefined })
              }}
              aria-haspopup="dialog"
            >
              <DishThumb
                name={g.name}
                imagePath={g.image}
                tags={g.tags}
                sizes="44px"
                className="h-11 w-11 shrink-0 rounded-xl"
                emojiClassName="text-[22px]"
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-[15px] font-medium text-ink">
                  <span className="truncate">{g.name}</span>
                  {g.hasInstructions && (
                    <BookOpen
                      aria-label={t('picker.howTo')}
                      className="h-3.5 w-3.5 shrink-0 text-secondary/60"
                    />
                  )}
                </span>
                <span className="mt-0.5 block break-all text-xs text-secondary">
                  {g.who}
                </span>
              </span>
            </button>
            {onNote && mine[g.dishId] > 0 && (
              <button
                type="button"
                className={`grid size-10 shrink-0 place-items-center rounded-full ${
                  g.myNote
                    ? 'bg-accent/10 text-accent hover:bg-accent/15'
                    : 'text-secondary hover:bg-surface hover:text-accent'
                }`}
                aria-pressed={Boolean(g.myNote)}
                aria-label={t('detail.note', { name: g.name })}
                title={t('detail.note', { name: g.name })}
                onClick={() => {
                  setNoteFailed(false)
                  setEditor({ id: g.dishId, note: g.myNote ?? '' })
                }}
              >
                <NotebookPen size={18} />
              </button>
            )}
            {onRemove && (canRemoveAll || mine[g.dishId] > 0) && (
              <button
                type="button"
                className="grid size-10 shrink-0 place-items-center rounded-full text-danger hover:bg-danger/10 disabled:opacity-40"
                aria-label={removeLabel(g)}
                title={removeLabel(g)}
                disabled={removing.includes(g.dishId)}
                onClick={() => {
                  if (canRemoveAll && g.hasOthers) setTargetId(g.dishId)
                  else void remove(g.dishId, 'mine')
                }}
              >
                <Trash2 size={18} />
              </button>
            )}
          </div>
        ))}
      </List>

      {editor && editing && (
        <Dialog
          open
          onOpenChange={(open) => !open && !saving && setEditor(null)}
        >
          <DialogContent
            title={t('detail.note', { name: editing.name })}
            aria-describedby={descriptionId}
            bottomSheet
          >
            <textarea
              rows={2}
              maxLength={50}
              disabled={saving}
              aria-label={t('detail.noteHint')}
              placeholder={t('detail.noteHint')}
              className="mf-trough w-full resize-none rounded-xl p-3"
              value={editor.note}
              onKeyDown={(event) => {
                if (
                  event.key === 'Enter' &&
                  (event.metaKey || event.ctrlKey) &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault()
                  void saveNote()
                }
              }}
              onChange={(event) =>
                setEditor({ ...editor, note: event.target.value })
              }
            />
            <div className="my-3 flex flex-wrap gap-2">
              {['mild', 'cilantro', 'oil', 'lunch'].map((key) => {
                const label = t('detail.note.' + key)
                const selected = editor.note.includes(label)
                const next = toggleNoteTag(editor.note, label, sep)
                return (
                  <Button
                    key={key}
                    size="sm"
                    variant={selected ? 'secondary' : 'tonal'}
                    aria-pressed={selected}
                    disabled={saving || next === null}
                    onClick={() => {
                      if (next !== null) setEditor({ ...editor, note: next })
                    }}
                  >
                    {label}
                  </Button>
                )
              })}
            </div>
            <div className="mb-3 flex justify-between gap-3 text-xs text-secondary">
              <p id={descriptionId}>{t('detail.noteShared')}</p>
              <span className="shrink-0 tabular-nums">{editor.note.length}/50</span>
            </div>
            {noteFailed && (
              <p role="alert" className="mb-3 text-sm text-danger">
                {t('home.failed')}
              </p>
            )}
            <div className="flex gap-2">
              <Button
                variant="ghost"
                disabled={saving || !editor.note}
                onClick={() => setEditor({ ...editor, note: '' })}
              >
                {t('detail.noteClear')}
              </Button>
              <Button className="grow" loading={saving} onClick={saveNote}>
                {t('common.save')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {target && (
        <Dialog open onOpenChange={(v) => !v && setTargetId(null)}>
          <DialogContent title={target.name} bottomSheet>
            <p className="mb-4 break-words text-sm text-secondary">
              {t('detail.removeHint', { who: target.who })}
            </p>
            <div className="grid gap-2">
              {mine[target.dishId] > 0 && (
                <Button
                  variant="secondary"
                  onClick={() => void remove(target.dishId, 'mine')}
                >
                  {t('detail.removeMine')}
                </Button>
              )}
              <Button
                variant="danger"
                onClick={() => void remove(target.dishId, 'all')}
              >
                {t('detail.removeAll')}
              </Button>
              <Button variant="ghost" onClick={() => setTargetId(null)}>
                {t('common.cancel')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {open && (
        <LazyDish
          key={open.dishId}
          id={open.dishId}
          name={open.name}
          preview={{
            name: open.name,
            imagePath: open.image,
            coverSrc: open.coverSrc,
            tags: open.tags,
            description: open.description,
            hasInstructions: open.hasInstructions,
          }}
          version={dishVersion}
          onClose={() => setOpen(null)}
          footer={() => (
            <div className="mf-inset flex items-start gap-2 rounded-2xl px-3.5 py-3 text-sm">
              <Refrigerator className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              <span className="text-secondary">
                {open.pantry.length > 0
                  ? t('detail.pantryHas', { items: open.pantry.join(sep) })
                  : t('detail.pantryNone')}
              </span>
            </div>
          )}
        />
      )}
    </>
  )
}
