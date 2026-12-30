'use client'

import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { Camera } from 'lucide-react'
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogClose,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Avatar } from '@/components/ui/avatar'
import { useToast } from '@/components/ui/toast'
import { useT } from '@/components/i18n-provider'
import { compressImage } from '@/lib/client/compress-image'
import { updateProfile } from '@/lib/actions/profile'

const ImageCropper = dynamic(
  () => import('@/components/ui/image-cropper').then((m) => m.ImageCropper),
  { loading: () => null },
)

export function EditProfile({
  name: initName,
  avatarPath,
  children,
}: {
  name: string
  avatarPath: string | null
  children: React.ReactNode
}) {
  const router = useRouter()
  const t = useT()
  const toast = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const cropUrlRef = useRef<string | null>(null)
  const previewUrlRef = useRef<string | null>(null)
  const savedPreview = avatarPath ? `/api/uploads/${avatarPath}` : null
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(initName)
  const [blob, setBlob] = useState<Blob | null>(null)
  const [preview, setPreview] = useState<string | null>(savedPreview)
  const [cropSrc, setCropSrc] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  const replaceCropSrc = useCallback((next: string | null) => {
    if (cropUrlRef.current) URL.revokeObjectURL(cropUrlRef.current)
    cropUrlRef.current = next
    setCropSrc(next)
  }, [])

  const replacePreview = useCallback(
    (next: string | null, isObjectUrl: boolean) => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
      previewUrlRef.current = isObjectUrl ? next : null
      setPreview(next)
    },
    [],
  )

  const resetDraft = useCallback(() => {
    replaceCropSrc(null)
    replacePreview(savedPreview, false)
    setBlob(null)
    setName(initName)
    setError('')
  }, [initName, replaceCropSrc, replacePreview, savedPreview])

  useEffect(() => {
    return () => {
      if (cropUrlRef.current) URL.revokeObjectURL(cropUrlRef.current)
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
      cropUrlRef.current = null
      previewUrlRef.current = null
    }
  }, [])

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (!f) return
    replaceCropSrc(URL.createObjectURL(f))
    e.target.value = '' // 允许再次选同一文件
  }

  const onCropped = async (cropped: Blob) => {
    if (!cropSrc || cropUrlRef.current !== cropSrc) return
    const compressed = await compressImage(cropped, 512)
    if (cropUrlRef.current !== cropSrc) return
    setBlob(compressed)
    replacePreview(URL.createObjectURL(compressed), true)
    replaceCropSrc(null)
  }

  const submit = () => {
    if (pending) return
    setError('')
    if (!name.trim()) return setError(t('err.nameRequired'))
    const form = new FormData()
    form.set('name', name)
    if (blob) form.set('avatar', blob, 'avatar.jpg')
    startTransition(async () => {
      try {
        const res = await updateProfile(form)
        if (res.ok) {
          resetDraft()
          setOpen(false)
          toast.success(t('common.saved'))
          router.refresh()
        } else setError(res.error)
      } catch {
        setError(t('err.saveFailed'))
      }
    })
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (pending) return
          setOpen(o)
          resetDraft()
        }}
      >
        <DialogTrigger asChild>{children}</DialogTrigger>
        <DialogContent title={t('profile.title')}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
            className="flex flex-col items-center gap-4"
          >
            {/* 头像（点击更换） */}
            <button
              type="button"
              disabled={pending}
              onClick={() => fileRef.current?.click()}
              className="relative h-24 w-24"
            >
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={preview}
                  alt={name}
                  className="h-24 w-24 rounded-full object-cover"
                />
              ) : (
                <Avatar name={name || initName} size={96} />
              )}
              <span className="absolute bottom-0 right-0 flex h-8 w-8 items-center justify-center rounded-full border-2 border-tint bg-accent-strong text-white">
                <Camera className="h-4 w-4" />
              </span>
            </button>
            <p className="text-xs text-secondary">{t('profile.tapPhoto')}</p>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={pick}
            />

            <div className="w-full">
              <Label htmlFor="profile-name">{t('login.nickname')}</Label>
              <Input
                disabled={pending}
                id="profile-name"
                value={name}
                maxLength={12}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            {error && (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            )}

            <Button
              className="w-full"
              size="lg"
              loading={pending}
              type="submit"
            >
              {t('common.save')}
            </Button>
            <DialogClose disabled={pending} type="button" className="sr-only">
              {t('common.cancel')}
            </DialogClose>
          </form>
        </DialogContent>
      </Dialog>

      {cropSrc && (
        <ImageCropper
          src={cropSrc}
          aspect={1}
          maxSide={512}
          onCancel={() => replaceCropSrc(null)}
          onConfirm={onCropped}
        />
      )}
    </>
  )
}
