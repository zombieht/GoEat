'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import Cropper from 'react-easy-crop'
import 'react-easy-crop/react-easy-crop.css'
import { Button } from '@/components/ui/button'
import { useT } from '@/components/i18n-provider'
import { useHistoryDismiss } from '@/components/ui/use-history-dismiss'
import { getCroppedBlob, type CropArea } from '@/lib/client/crop-image'

/** 全屏图片裁剪器。aspect=1 为方形（圆形预览，用于头像）。 */
export function ImageCropper({
  src,
  aspect = 1,
  maxSide = 1024,
  onCancel,
  onConfirm,
}: {
  src: string
  aspect?: number
  maxSide?: number
  onCancel: () => void
  onConfirm: (blob: Blob) => void | Promise<void>
}) {
  const t = useT()
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [pixels, setPixels] = useState<CropArea | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const busyRef = useRef(busy)
  const onCancelRef = useRef(onCancel)
  useEffect(() => {
    busyRef.current = busy
    onCancelRef.current = onCancel
  }, [busy, onCancel])
  useHistoryDismiss(true, () => {
    if (!busyRef.current) onCancelRef.current()
  })

  const onCropComplete = useCallback((_: unknown, areaPixels: CropArea) => {
    setPixels(areaPixels)
  }, [])

  const confirm = async () => {
    if (!pixels) return
    setBusy(true)
    setFailed(false)
    try {
      const blob = await getCroppedBlob(src, pixels, maxSide)
      await onConfirm(blob)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && !busy && onCancel()}>
      <Dialog.Portal>
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-[60] flex flex-col bg-black/85"
        >
          <Dialog.Title className="sr-only">
            {t(aspect === 1 ? 'profile.crop' : 'dishform.crop')}
          </Dialog.Title>
          <div className="relative flex-1">
            <Cropper
              image={src}
              crop={crop}
              zoom={zoom}
              aspect={aspect}
              cropShape={aspect === 1 ? 'round' : 'rect'}
              showGrid={false}
              onCropChange={setCrop}
              onZoomChange={setZoom}
              onCropComplete={onCropComplete}
            />
          </div>
          <div className="space-y-4 bg-base p-5 pb-[calc(env(safe-area-inset-bottom)+20px)]">
            <input
              type="range"
              min={1}
              max={3}
              step={0.01}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="w-full"
              style={{ accentColor: 'var(--mf-accent-strong)' }}
              aria-label={t(aspect === 1 ? 'profile.zoom' : 'dishform.zoom')}
            />
            {failed && (
              <p role="alert" className="text-danger">
                {t('err.saveFailed')}
              </p>
            )}
            <div className="flex gap-3">
              <Button
                variant="trough"
                className="flex-1"
                disabled={busy}
                onClick={onCancel}
              >
                {t('common.cancel')}
              </Button>
              <Button
                className="flex-1"
                disabled={!pixels}
                loading={busy}
                onClick={confirm}
              >
                {t('common.save')}
              </Button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
