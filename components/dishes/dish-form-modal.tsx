'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import dynamic from 'next/dynamic'
import { recipeText, type RecipeCard } from '@/lib/recipe/card'
import { useRouter } from 'next/navigation'
import {
  ImagePlus,
  X,
  Plus,
  Trash2,
  Archive,
  ArchiveRestore,
  ArrowLeft,
} from 'lucide-react'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { DialogContent } from '@/components/ui/dialog'
import { Input, Textarea } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { useT, useLocale } from '@/components/i18n-provider'
import { useToast } from '@/components/ui/toast'
import { PRESET_TAGS, PRESET_TAGS_EN } from '@/lib/dish-categories'
import { cn } from '@/lib/utils'
import { compressImage } from '@/lib/client/compress-image'
import {
  createDish,
  updateDish,
  deleteDish,
  setDishStatus,
} from '@/lib/actions/dishes'
import { getRecipeFeatures } from '@/lib/actions/recipe-generate'
import { DishCreate } from './dish-create'
import type { GeneratedRecipe } from '@/lib/recipe/llm'
import type { Dish } from '@/lib/db/schema'

const RecipeEditor = dynamic(
  () => import('./recipe-editor').then((m) => m.RecipeEditor),
  { loading: () => null },
)

function splitTags(raw: string): string[] {
  return raw
    .split(/[,，\s]+/)
    .map((x) => x.trim())
    .filter(Boolean)
}

export function DishFormModal({
  mode,
  dish,
  onOpenChange,
  suggestedTags = [],
}: {
  mode: 'create' | 'edit'
  dish?: Dish
  onOpenChange: (open: boolean) => void
  /** 菜品库里已有的标签，作为快捷选项 */
  suggestedTags?: string[]
}) {
  const router = useRouter()
  const t = useT()
  const locale = useLocale()
  const toast = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [features, setFeatures] =
    useState<Awaited<ReturnType<typeof getRecipeFeatures>>>()
  useEffect(() => {
    getRecipeFeatures()
      .then(setFeatures)
      .catch(() => setFeatures({ image: false, name: false, cover: false }))
  }, [])
  const [discard, setDiscard] = useState<'back' | 'close' | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const deleteTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  )
  const [editing, setEditing] = useState(mode === 'edit')
  const [draft, setDraft] = useState<GeneratedRecipe>()
  const [duplicate, setDuplicate] = useState('')
  const editor = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (editing && mode === 'create') editor.current?.focus()
  }, [editing, mode])
  const [showInstructions, setShowInstructions] = useState(
    Boolean(dish?.instructions),
  )
  const [name, setName] = useState(dish?.name ?? '')
  const [description, setDescription] = useState(dish?.description ?? '')
  const [instructions, setInstructions] = useState(dish?.instructions ?? '')
  const [card, setCard] = useState<RecipeCard | null>(dish?.recipeCard ?? null)
  const [illustrated, setIllustrated] = useState(Boolean(dish?.recipeCard))
  const builtin = /^dishes\/howtocook-[a-f0-9]{16}\.webp$/.test(
    dish?.imagePath ?? '',
  )
  const [tags, setTags] = useState((dish?.tags ?? []).join(' '))
  const [blob, setBlob] = useState<Blob | null>(null)
  const [objectPreview, setObjectPreviewUrl] = useState<string | null>(null)
  const [clearImage, setClearImage] = useState(false)
  const [compressing, setCompressing] = useState(false)
  const preview =
    objectPreview ??
    (!clearImage && dish?.imagePath ? `/api/uploads/${dish.imagePath}` : null)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const mountedRef = useRef(true)
  const objectPreviewRef = useRef<string | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clearTimeout(deleteTimer.current)
      if (objectPreviewRef.current)
        URL.revokeObjectURL(objectPreviewRef.current)
    }
  }, [])

  const setObjectPreview = (value: string | null) => {
    if (objectPreviewRef.current) URL.revokeObjectURL(objectPreviewRef.current)
    objectPreviewRef.current = value
    setObjectPreviewUrl(value)
  }

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget
    const f = input.files?.[0]
    if (!f) return
    setCompressing(true)
    setError('')
    try {
      const compressed = await compressImage(f)
      if (!mountedRef.current) return
      setObjectPreview(URL.createObjectURL(compressed))
      setBlob(compressed)
    } catch {
      if (mountedRef.current) setError(t('dishform.imageFailed'))
    } finally {
      input.value = ''
      if (mountedRef.current) setCompressing(false)
    }
  }

  function removePreview() {
    // 先撤销本地选图，再次清除原图才会在保存时删除它。
    if (!blob) setClearImage(true)
    setBlob(null)
    setObjectPreview(null)
    setError('')
  }

  function editDraft(recipe?: GeneratedRecipe, cover?: Blob) {
    setDraft(recipe)
    setError('')
    setDuplicate('')
    setName(recipe?.name ?? '')
    setDescription(recipe?.description ?? '')
    setInstructions(recipe?.instructions ?? '')
    setCard(recipe?.recipeCard ?? null)
    setShowInstructions(!!recipe)
    setIllustrated(!!recipe?.recipeCard)
    setTags(recipe?.tags.join(' ') ?? '')
    setBlob(cover ?? null)
    setObjectPreview(cover ? URL.createObjectURL(cover) : null)
    setEditing(true)
  }

  const run = (action: () => Promise<void>) =>
    startTransition(async () => {
      try {
        await action()
      } catch {
        setError(t('err.saveFailed'))
      }
    })

  const submit = () => {
    if (pending || compressing) return
    setError('')
    if (!name.trim()) return setError(t('err.dishNameRequired'))
    const form = new FormData()
    form.set('name', name)
    form.set('description', description)
    if (illustrated) {
      if (
        !card ||
        card.ingredients.some(
          (item) =>
            !item.name.trim() ||
            (item.amount !== null &&
              !(item.amount > 0 && item.amount <= 1_000_000)),
        ) ||
        card.steps.some(
          (step) => !step.content.trim() || step.content.length > 2000,
        ) ||
        recipeText(card).length > 50_000
      ) {
        return setError(t('dishform.cardInvalid'))
      }
      form.set('recipeCard', JSON.stringify(card))
    } else {
      form.set('instructions', instructions)
    }
    form.set('tags', tags)
    if (blob) form.set('image', blob, 'dish.jpg')
    else if (clearImage) form.set('clearImage', '1')
    if (duplicate === name.trim()) form.set('allowDuplicate', '1')
    run(async () => {
      const res =
        mode === 'create'
          ? await createDish(form)
          : await updateDish(dish!.id, form)
      if (res.ok) {
        toast.success(
          res.coverPending
            ? t('dishform.coverPending')
            : mode === 'create'
              ? t('dishform.added')
              : t('common.saved'),
        )
        close()
        router.refresh()
      } else {
        if ('duplicate' in res && res.duplicate) setDuplicate(name.trim())
        setError(res.error)
      }
    })
  }

  const runStatus = (status: 'active' | 'archived') =>
    run(async () => {
      const res = await setDishStatus(dish!.id, status)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success(
        t(status === 'archived' ? 'dishform.archived' : 'dishform.restored'),
      )
      close()
      router.refresh()
    })

  const runDelete = () => {
    // 两步确认：误触一下不至于把菜删掉
    if (!confirmDelete) {
      setConfirmDelete(true)
      deleteTimer.current = setTimeout(() => setConfirmDelete(false), 3000)
      return
    }
    clearTimeout(deleteTimer.current)
    setConfirmDelete(false)
    run(async () => {
      const res = await deleteDish(dish!.id)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success(t('dishform.deleted'))
      close()
      router.refresh()
    })
  }

  const tagList = splitTags(tags)
  const toggleTag = (tag: string) => {
    const has = tagList.includes(tag)
    setTags(
      (has
        ? tagList.filter((x) => x !== tag)
        : [...tagList, tag].slice(0, 6)
      ).join(' '),
    )
  }
  const presets = locale === 'en' ? PRESET_TAGS_EN : PRESET_TAGS
  const tagOptions = [
    ...new Set([...presets, ...suggestedTags, ...tagList]),
  ].slice(0, 18)

  function close() {
    if (mountedRef.current) onOpenChange(false)
  }

  const dirty =
    mode === 'create' &&
    editing &&
    Boolean(name || description || blob || tags || instructions || card)
  function requestExit(target: 'back' | 'close') {
    if (pending || compressing) return
    if (dirty) setDiscard(target)
    else if (target === 'back') setEditing(false)
    else close()
  }

  function guardClose(event: Event) {
    event.preventDefault()
    requestExit('close')
  }

  return (
    <DialogContent
      title={
        mode === 'create' ? t('dishform.addTitle') : t('dishform.editTitle')
      }
      onRequestClose={() => requestExit('close')}
      onEscapeKeyDown={guardClose}
      onPointerDownOutside={guardClose}
    >
      {!editing ? (
        <DishCreate features={features} onEdit={editDraft} />
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
          ref={editor}
          tabIndex={-1}
          className="space-y-4 outline-none"
        >
          {mode === 'create' && (
            <button
              type="button"
              disabled={pending || compressing}
              className="flex items-center gap-2 text-sm font-semibold text-accent"
              onClick={() => requestExit('back')}
            >
              <ArrowLeft className="size-4" />
              {t('dishform.back')}
            </button>
          )}
          {draft && (
            <div
              className="mf-tonal space-y-1 rounded-2xl p-3 text-sm text-ink"
              role="status"
            >
              <p>{t('dishform.review')}</p>
              {draft.additions.length > 0 && (
                <details open>
                  <summary className="cursor-pointer font-semibold">
                    {t('dishform.additions')}
                  </summary>
                  <ul className="list-disc pl-5">
                    {draft.additions.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}

          {/* 图片 */}
          <div className="relative">
            <button
              type="button"
              disabled={pending || compressing}
              onClick={() => fileRef.current?.click()}
              className={cn(
                'relative flex w-full items-center justify-center overflow-hidden rounded-2xl mf-inset',
                preview ? 'aspect-[4/3]' : 'h-24',
              )}
            >
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={preview}
                  alt={t('dishform.previewAlt')}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="flex items-center gap-2 text-secondary">
                  <ImagePlus className="h-6 w-6" />
                  <span className="text-sm">{t('dishform.photo')}</span>
                </span>
              )}
            </button>
            {preview && (
              <button
                type="button"
                disabled={pending || compressing}
                aria-label={t('dishform.clearPhoto')}
                className="absolute right-2 top-2 flex size-9 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
                onClick={removePreview}
              >
                <X className="size-5" />
              </button>
            )}
          </div>
          {!preview && features?.cover && (
            <p className="text-xs leading-5 text-secondary">
              {t('dishform.autoCover')}
            </p>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={pick}
          />

          <div>
            <Label htmlFor="dish-name">{t('dishform.name')}</Label>
            <Input
              id="dish-name"
              placeholder={t('dishform.namePh')}
              value={name}
              maxLength={30}
              onChange={(e) => {
                setName(e.target.value)
                setDuplicate('')
                setError('')
              }}
            />
          </div>
          <div>
            <Label htmlFor="dish-tags">{t('dishform.tags')}</Label>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {tagOptions.map((tag) => {
                const on = tagList.includes(tag)
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    aria-pressed={on}
                    className={cn(
                      'rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors',
                      on
                        ? 'bg-accent-strong text-white'
                        : 'bg-trough text-secondary active:bg-black/10',
                    )}
                  >
                    {tag}
                  </button>
                )
              })}
            </div>
            <Input
              id="dish-tags"
              placeholder={t('dishform.tagsPh')}
              value={tags}
              onChange={(e) => setTags(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="dish-desc">{t('dishform.note')}</Label>
            <Textarea
              id="dish-desc"
              placeholder={t('dishform.notePh')}
              value={description}
              maxLength={200}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          {!builtin && (
            <div className="flex rounded-full bg-trough p-1 text-sm font-semibold">
              {[false, true].map((active) => (
                <button
                  type="button"
                  key={String(active)}
                  aria-pressed={illustrated === active}
                  className="min-h-10 flex-1 rounded-full text-secondary aria-pressed:bg-surface aria-pressed:text-accent aria-pressed:shadow-sm"
                  onClick={() => {
                    if (active === illustrated) return
                    if (active && !card) {
                      setCard({
                        servings: '',
                        difficulty: null,
                        ingredients: [{ name: '', amount: null, unit: '' }],
                        steps: [{ title: '', content: instructions }],
                      })
                    } else if (!active && card) {
                      if (card.ingredients.some((item) => item.name.trim())) {
                        setInstructions(recipeText(card))
                      } else {
                        setInstructions(
                          card.steps.map((step) => step.content).join('\n'),
                        )
                      }
                      setShowInstructions(true)
                    }
                    setIllustrated(active)
                  }}
                >
                  {t(active ? 'dishform.modeCard' : 'dishform.modeText')}
                </button>
              ))}
            </div>
          )}
          {illustrated && card ? (
            <RecipeEditor card={card} change={setCard} />
          ) : !showInstructions ? (
            <button
              type="button"
              onClick={() => setShowInstructions(true)}
              className="inline-flex items-center gap-1 text-sm font-medium text-accent"
            >
              <Plus className="h-4 w-4" />
              {t('dishform.addInstructions')}
            </button>
          ) : (
            <div>
              <Label htmlFor="dish-instructions">
                {t('dishform.instructions')}
              </Label>
              <Textarea
                id="dish-instructions"
                placeholder={t('dishform.instructionsPh')}
                value={instructions}
                maxLength={50000}
                className="min-h-40 leading-6"
                onChange={(e) => {
                  setInstructions(e.target.value)
                  setCard(null)
                }}
              />
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}

          <Button
            className="w-full"
            size="lg"
            loading={pending || compressing}
            type="submit"
          >
            {duplicate
              ? t('dishform.keepBoth')
              : mode === 'create'
                ? t('common.add')
                : t('common.save')}
          </Button>

          {mode === 'edit' && (
            <div className="flex flex-wrap gap-2 pt-1">
              {dish!.status === 'active' ? (
                <Button
                  type="button"
                  variant="trough"
                  size="sm"
                  className="flex-1"
                  disabled={pending}
                  onClick={() => runStatus('archived')}
                >
                  <Archive className="h-4 w-4" />
                  {t('dishform.archive')}
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="trough"
                  size="sm"
                  className="flex-1"
                  disabled={pending}
                  onClick={() => runStatus('active')}
                >
                  <ArchiveRestore className="h-4 w-4" />
                  {t('dishform.restore')}
                </Button>
              )}
              <Button
                type="button"
                variant="danger"
                size="sm"
                className="flex-1"
                disabled={pending}
                onClick={runDelete}
              >
                <Trash2 className="h-4 w-4" />
                {confirmDelete
                  ? t('dishform.confirmDelete')
                  : t('common.delete')}
              </Button>
            </div>
          )}
        </form>
      )}
      <ConfirmDialog
        open={discard !== null}
        onOpenChange={(open) => {
          if (!open) setDiscard(null)
        }}
        title={locale === 'zh' ? '放弃草稿？' : 'Discard draft?'}
        description={t('dishform.discard')}
        confirmLabel={locale === 'zh' ? '放弃草稿' : 'Discard draft'}
        onConfirm={() => {
          setDiscard(null)
          if (discard === 'back') setEditing(false)
          else close()
        }}
      />
    </DialogContent>
  )
}
