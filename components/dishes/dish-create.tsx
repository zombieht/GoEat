'use client'

import dynamic from 'next/dynamic'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ChevronRight,
  ImagePlus,
  PencilLine,
  ScanLine,
  Sparkles,
  X,
} from 'lucide-react'
import { useT } from '@/components/i18n-provider'
import { Button } from '@/components/ui/button'
import { Input, Textarea } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { compressImage } from '@/lib/client/compress-image'
import {
  generateRecipe,
  type getRecipeFeatures,
} from '@/lib/actions/recipe-generate'
import type { GeneratedRecipe } from '@/lib/recipe/llm'
import { MAX_SCREENSHOTS, MAX_SCREENSHOT_BYTES } from '@/lib/recipe/limits'

const ImageCropper = dynamic(
  () => import('@/components/ui/image-cropper').then((m) => m.ImageCropper),
  { loading: () => null },
)
const choices = [
  ['manual', PencilLine],
  ['image', ScanLine],
  ['name', Sparkles],
] as const
type Choice = (typeof choices)[number][0]
type Screenshot = { url: string; blob: Blob }

export function DishCreate({
  onEdit,
  features,
}: {
  features?: Awaited<ReturnType<typeof getRecipeFeatures>>
  onEdit: (recipe?: GeneratedRecipe, cover?: Blob) => void
}) {
  const t = useT()
  const [mode, setMode] = useState<Choice>()
  const [name, setName] = useState('')
  const [people, setPeople] = useState('2')
  const [preferences, setPreferences] = useState('')
  const [complete, setComplete] = useState(true)
  const [screens, setScreens] = useState<Screenshot[]>([])
  const [crop, setCrop] = useState<string>()
  const [cover, setCover] = useState<{ source: string; blob: Blob }>()
  const [busy, setBusy] = useState(false)
  const [compressing, setCompressing] = useState(false)
  const [error, setError] = useState('')
  const files = useRef<HTMLInputElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const urls = useRef(new Set<string>())
  const image = mode === 'image'

  useEffect(() => {
    const active = urls.current
    return () => {
      active.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [])
  useEffect(() => {
    panel.current?.focus()
  }, [mode])

  async function addImages(input: File[]) {
    if (!input.length || busy || compressing) return
    if (input.length + screens.length > MAX_SCREENSHOTS)
      return setError(t('dishform.invalidImages'))
    setCompressing(true)
    setError('')
    try {
      const blobs: Blob[] = []
      for (const file of input) {
        if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) throw new Error()
        const blob = await compressImage(file, 2048, 0.88, MAX_SCREENSHOT_BYTES)
        if (blob === file || blob.size > MAX_SCREENSHOT_BYTES) throw new Error()
        blobs.push(blob)
      }
      if (!panel.current) return
      const added = blobs.map((blob) => {
        const url = URL.createObjectURL(blob)
        urls.current.add(url)
        return { blob, url }
      })
      setScreens((prev) => [...prev, ...added])
    } catch {
      setError(t('dishform.invalidImages'))
    } finally {
      setCompressing(false)
    }
  }

  function remove(url: string) {
    if (cover?.source === url) setCover(undefined)
    setScreens(screens.filter((s) => s.url !== url))
    urls.current.delete(url)
    URL.revokeObjectURL(url)
    setError('')
  }

  async function generate() {
    if (busy || compressing || !mode) return
    const form = new FormData()
    form.set('mode', mode)
    if (image) {
      for (const screen of screens)
        form.append('images', screen.blob, 'screen.jpg')
      form.set('complete', complete ? '1' : '0')
    } else {
      form.set('name', name)
      form.set('people', people)
      form.set('preferences', preferences)
    }
    setError('')
    setBusy(true)
    try {
      const result = await generateRecipe(form)
      if (!result.ok) setError(result.error)
      else if (panel.current)
        onEdit(result.recipe, image ? cover?.blob : undefined)
    } catch {
      setError(t('dishform.failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      ref={panel}
      tabIndex={-1}
      className="space-y-4 outline-none"
      onPaste={(e) => {
        if (!image || crop || !e.clipboardData.files.length) return
        e.preventDefault()
        void addImages(Array.from(e.clipboardData.files))
      }}
    >
      {!mode ? (
        <>
          {choices.map(([key, Icon]) => {
            const disabled = key !== 'manual' && !features?.[key]
            return (
              <button
                type="button"
                key={key}
                disabled={disabled}
                className="mf-raised mf-pressable flex w-full items-center gap-3 rounded-2xl p-4 text-left disabled:opacity-65"
                onClick={() => (key === 'manual' ? onEdit() : setMode(key))}
              >
                <span className="mf-tonal flex size-11 shrink-0 items-center justify-center rounded-2xl text-accent">
                  <Icon className="size-5" />
                </span>
                <span className="flex-1">
                  <span className="flex items-center gap-2 font-semibold text-ink">
                    {t(key === 'name' ? 'dishform.byName' : 'dishform.' + key)}
                    {key !== 'manual' && (
                      <span className="rounded-md bg-accent/10 px-1.5 text-xs text-accent">
                        AI
                      </span>
                    )}
                  </span>
                  <span className="mt-1 block text-xs leading-5 text-secondary">
                    {disabled && features
                      ? t('dishform.disabled')
                      : t('dishform.' + key + 'Hint')}
                  </span>
                </span>
                {!disabled && (
                  <ChevronRight className="size-4 text-secondary" />
                )}
              </button>
            )
          })}
        </>
      ) : (
        <>
          <button
            type="button"
            disabled={busy || compressing}
            onClick={() => {
              setMode(undefined)
              setError('')
            }}
            className="flex items-center gap-2 text-sm font-semibold text-accent"
          >
            <ArrowLeft className="size-4" />
            {t('dishform.back')}
          </button>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault()
              void generate()
            }}
          >
            <fieldset
              disabled={busy || compressing}
              className="min-w-0 space-y-4"
            >
              <legend className="mb-2 font-semibold">
                {t(image ? 'dishform.image' : 'dishform.byName')}
              </legend>
              {image ? (
                <>
                  <input
                    hidden
                    ref={files}
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      void addImages(Array.from(e.target.files ?? []))
                      e.target.value = ''
                    }}
                  />
                  <button
                    type="button"
                    disabled={screens.length >= MAX_SCREENSHOTS}
                    onClick={() => files.current?.click()}
                    className="mf-inset flex w-full flex-col items-center gap-2 rounded-2xl p-5 text-sm text-accent"
                  >
                    <ImagePlus className="size-6" />
                    {t('dishform.upload')} · {screens.length}/{MAX_SCREENSHOTS}
                    <span className="text-xs text-secondary">
                      JPG / PNG / WebP
                    </span>
                  </button>
                  {!!screens.length && (
                    <div className="grid grid-cols-3 gap-3">
                      {screens.map(({ url }, i) => (
                        <div key={url} className="relative">
                          <button
                            type="button"
                            className="w-full text-xs font-semibold text-accent"
                            onClick={() => setCrop(url)}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              alt={t('dishform.screen', { n: i + 1 })}
                              src={url}
                              width={120}
                              height={96}
                              className="mb-1 h-24 w-full rounded-xl object-cover"
                            />
                            {t(
                              cover?.source === url
                                ? 'dishform.selected'
                                : 'dishform.crop',
                            )}
                          </button>
                          <button
                            type="button"
                            aria-label={t('dishform.remove', { n: i + 1 })}
                            className="absolute right-1 top-1 rounded-full bg-black/70 p-1.5 text-white"
                            onClick={() => remove(url)}
                          >
                            <X className="size-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {cover && (
                    <button
                      type="button"
                      className="text-sm text-accent"
                      onClick={() => setCover(undefined)}
                    >
                      {t('dishform.noCover')}
                    </button>
                  )}
                  <div className="flex items-center justify-between gap-2 text-sm">
                    {t('dishform.complete')}
                    <Switch
                      checked={complete}
                      label={t('dishform.complete')}
                      onChange={setComplete}
                    />
                  </div>
                </>
              ) : (
                <>
                  <Input
                    required
                    aria-label={t('dishform.name')}
                    value={name}
                    maxLength={30}
                    placeholder={t('dishform.example')}
                    onChange={(e) => setName(e.target.value)}
                  />
                  <div>
                    <Label htmlFor="ai-people">{t('dishform.people')}</Label>
                    <Input
                      type="number"
                      required
                      id="ai-people"
                      min={1}
                      max={20}
                      value={people}
                      onChange={(e) => setPeople(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label htmlFor="ai-preferences">
                      {t('dishform.preferences')}
                    </Label>
                    <Textarea
                      id="ai-preferences"
                      maxLength={300}
                      value={preferences}
                      placeholder={t('dishform.preferencesHint')}
                      onChange={(e) => setPreferences(e.target.value)}
                    />
                  </div>
                </>
              )}
            </fieldset>
            <p className="text-xs leading-5 text-secondary">
              {t(image ? 'dishform.privacy' : 'dishform.textPrivacy')}
            </p>
            {error && (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            )}
            <Button
              type="submit"
              size="lg"
              className="w-full"
              loading={busy || compressing}
              disabled={image ? !screens.length : !name.trim()}
            >
              <Sparkles className="size-4" />
              {t(image ? 'dishform.recognize' : 'dishform.generate')}
            </Button>
            {(busy || compressing) && (
              <p role="status" className="text-center text-xs text-secondary">
                {t(
                  compressing
                    ? 'dishform.compressing'
                    : image
                      ? 'dishform.reading'
                      : 'dishform.busy',
                )}
              </p>
            )}
          </form>
          {crop && (
            <ImageCropper
              src={crop}
              aspect={4 / 3}
              onCancel={() => setCrop(undefined)}
              onConfirm={(blob) => {
                setCover({ source: crop, blob })
                setCrop(undefined)
              }}
            />
          )}
        </>
      )}
    </div>
  )
}
