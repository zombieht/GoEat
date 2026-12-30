'use client'

import { useRef, useState, useTransition } from 'react'
import { Camera, Loader2 } from 'lucide-react'
import { useT } from '@/components/i18n-provider'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { List } from '@/components/ui/list'
import { useToast } from '@/components/ui/toast'
import {
  batchSavePantry,
  quickAddPantry,
  recognizePantryImages,
} from '@/lib/actions/pantry'
import { compressImage } from '@/lib/client/compress-image'
import { fmtQuantity, PANTRY_LOCATIONS, type PantryInput } from '@/lib/pantry'

type Candidate = { item: PantryInput; checked: boolean }

export function PantryQuickBar({
  visionEnabled,
  flush,
}: {
  visionEnabled: boolean
  flush: () => Promise<void>
}) {
  const t = useT()
  const toast = useToast()
  const picker = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<Candidate[]>([])
  const [scanError, setScanError] = useState('')
  const [scanning, scan] = useTransition()
  const [saving, save] = useTransition()
  const selected = rows.filter((row) => row.checked).map((row) => row.item)

  function submit(items?: PantryInput[]) {
    if (saving || (!items && !text.trim())) return
    save(async () => {
      try {
        await flush()
        const result = items
          ? await batchSavePantry(items)
          : await quickAddPantry(text)
        if (!result.ok) return void toast.error(result.error)
        toast.success(
          t('pantry.quickDone', {
            added: result.added,
            updated: result.updated,
          }),
        )
        if (items) {
          setOpen(false)
          setRows([])
        } else setText('')
      } catch {
        toast.error(t('home.failed'))
      }
    })
  }

  function recognize(files: File[]) {
    if (!files.length) return
    if (files.length > 4) return void toast.error(t('pantry.scanPick'))
    if (files.some((file) => file.size > 25 * 1024 * 1024))
      return void toast.error(t('err.imageTooLarge'))
    setRows([])
    setScanError('')
    scan(async () => {
      try {
        const form = new FormData()
        // 四张原图可能超出请求体限制，逐张缩放并控制内存占用。
        for (const file of files) {
          let blob = await compressImage(file, 2048, 0.88)
          if (blob.size > 2 * 1024 * 1024)
            blob = await compressImage(file, 1600, 0.78)
          if (blob.size > 2 * 1024 * 1024) throw new Error('IMAGE_TOO_LARGE')
          form.append('images', blob, file.name)
        }
        const result = await recognizePantryImages(form)
        if (!result.ok) return setScanError(result.error)
        if (!result.items.length) return setScanError(t('pantry.scanEmpty'))
        setRows(result.items.map((item) => ({ item, checked: true })))
      } catch (error) {
        setScanError(
          error instanceof Error && error.message === 'IMAGE_TOO_LARGE'
            ? t('err.imageTooLarge')
            : t('pantry.scanFailed'),
        )
      }
    })
  }

  return (
    <div className="mb-4">
      <form
        className="mf-inset rounded-[20px] p-2.5 transition-shadow focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent sm:p-3"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <textarea
          rows={2}
          maxLength={8192}
          className="block max-h-32 min-h-[44px] w-full resize-none bg-transparent px-1.5 py-1 text-base leading-6 text-ink placeholder:text-secondary/70 focus:outline-none sm:text-[15px] [field-sizing:content]"
          placeholder={t('pantry.quickPh')}
          aria-label={t('pantry.quickPh')}
          value={text}
          disabled={saving}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }
          }}
        />
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-[rgba(var(--mf-shadow)/0.08)] pt-2">
          {visionEnabled && (
            <Button
              type="button"
              variant="tonal"
              size="sm"
              className="rounded-full px-3"
              aria-label={t('pantry.scanBtn')}
              disabled={saving}
              onClick={() => setOpen(true)}
            >
              <Camera className="h-4 w-4" />
              {t('pantry.scanBtn')}
            </Button>
          )}
          <Button
            type="submit"
            size="sm"
            className="ml-auto rounded-full px-4"
            disabled={!text.trim() || saving}
            loading={saving && !open}
          >
            {t('pantry.quickAdd')}
          </Button>
        </div>
      </form>
      <p className="mt-1.5 px-1 text-xs text-secondary">
        {t('pantry.quickHint')}
      </p>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (scanning || saving) return
          setOpen(next)
          if (!next) {
            setRows([])
            setScanError('')
          }
        }}
      >
        <DialogContent
          title={t('pantry.scanTitle')}
          className="max-h-[90dvh] overflow-y-auto"
        >
          <p className="mb-4 text-sm text-secondary">{t('pantry.scanHint')}</p>
          <input
            ref={picker}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(event) => {
              recognize(Array.from(event.target.files ?? []))
              event.target.value = ''
            }}
          />
          <Button
            variant="tonal"
            className="w-full"
            disabled={scanning || saving}
            onClick={() => picker.current?.click()}
          >
            {scanning ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Camera className="h-4 w-4" />
            )}
            {t(scanning ? 'pantry.scanRunning' : 'pantry.scanPick')}
          </Button>
          {scanError && (
            <p role="alert" className="mt-3 text-sm text-danger">{scanError}</p>
          )}
          {rows.length > 0 && (
            <div className="mt-4 space-y-4">
              <List>
                {rows.map(({ item, checked }, index) => (
                  <div key={index} className="mf-row">
                    <label className="flex min-w-0 flex-1 items-center gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={saving || scanning}
                        className="h-4 w-4 accent-accent"
                        onChange={() =>
                          setRows(
                            rows.map((row, i) =>
                              i === index ? { ...row, checked: !checked } : row,
                            ),
                          )
                        }
                      />
                      <span className="min-w-0 text-sm font-medium text-ink">
                        {item.name}
                        <span className="block text-xs text-secondary">
                          {[
                            fmtQuantity(item.quantity, item.unit),
                            item.expiresOn,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                    </label>
                    <select
                      className="rounded-full bg-tint px-2 py-1.5 text-sm text-accent"
                      aria-label={item.name + ' ' + t('pantry.location')}
                      value={item.location}
                      disabled={!checked || scanning || saving}
                      onChange={(event) => {
                        const location = PANTRY_LOCATIONS.find(
                          (loc) => loc === event.target.value,
                        )
                        if (location)
                          setRows(
                            rows.map((row, i) =>
                              i === index
                                ? { ...row, item: { ...item, location } }
                                : row,
                            ),
                          )
                      }}
                    >
                      {PANTRY_LOCATIONS.map((loc) => (
                        <option key={loc} value={loc}>
                          {t(`pantry.loc.${loc}`)}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </List>
              <Button
                className="w-full"
                loading={saving}
                disabled={!selected.length || scanning}
                onClick={() => submit(selected)}
              >
                {t('pantry.scanConfirm', { n: selected.length })}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
