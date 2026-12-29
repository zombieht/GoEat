'use client'

import { useState } from 'react'
import { Download, ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/toast'
import { useT } from '@/components/i18n-provider'

export function BackupPanel() {
  const t = useT()
  const toast = useToast()
  const [busy, setBusy] = useState(false)

  async function download() {
    if (busy) return
    setBusy(true)
    try {
      const res = await fetch('/api/admin/backup', { cache: 'no-store' })
      if (res.status === 429) {
        toast.error(t('backup.busy'))
        return
      }
      if (!res.ok) {
        toast.error(t('backup.failed'))
        return
      }
      const disposition = res.headers.get('content-disposition') ?? ''
      const match = disposition.match(/filename="([^"]+)"/)
      const filename = match?.[1] || 'goeat-backup.zip'
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      toast.success(t('backup.done'))
    } catch {
      toast.error(t('backup.failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mf-raised space-y-3 p-4">
      <p className="relative text-sm leading-6 text-secondary">
        {t('backup.desc')}
      </p>
      <p className="relative flex items-start gap-2 rounded-xl bg-trough px-3 py-2 text-xs leading-5 text-secondary">
        <ShieldAlert
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-accent"
        />
        <span>{t('backup.secretHint')}</span>
      </p>
      <Button
        className="w-full"
        variant="tonal"
        loading={busy}
        onClick={() => void download()}
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        {t('backup.download')}
      </Button>
    </div>
  )
}
