'use client'

import { useEffect, useState } from 'react'
import { Download, RefreshCw } from 'lucide-react'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/button'
import { useT } from '@/components/i18n-provider'
import { checkUpdate, runUpdate } from '@/lib/actions/update'
import type { UpdateCheck } from '@/lib/update'

export function UpdatePanel({ current }: { current: string }) {
  const t = useT()
  const [check, setCheck] = useState<UpdateCheck | null>(null)
  const [pending, setPending] = useState(false)
  const [target, setTarget] = useState('')
  const [failed, setFailed] = useState(false)

  const [confirming, setConfirming] = useState(false)
  async function request(digest?: string) {
    if (pending) return
    setPending(true)
    setFailed(false)
    try {
      const result = digest ? await runUpdate(digest) : await checkUpdate()
      setCheck(result)
      if (result.ok && result.busy) setTarget(result.latest)
    } catch {
      setFailed(true)
    } finally {
      setConfirming(false)
      setPending(false)
    }
  }

  useEffect(() => {
    if (!target) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const end = Date.now() + 20 * 60 * 1000
    async function poll() {
      try {
        const res = await fetch('/api/admin/update', {
          cache: 'no-store',
          signal: AbortSignal.timeout(6000),
        })
        if (res.status === 403) return window.location.reload()
        if (res.ok) {
          const { busy, digests } = await res.json()
          if (stopped) return
          if (!busy) {
            if (digests.includes(target)) return window.location.reload()
            setFailed(true)
            setTarget('')
            return
          }
        }
      } catch {
        /* The server is briefly unavailable during replacement. */
      }
      if (stopped) return
      if (Date.now() > end) {
        setFailed(true)
        setTarget('')
        return
      }
      timer = setTimeout(poll, 4000)
    }
    timer = setTimeout(poll, 4000)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [target])

  const manual = check && !check.ok
  return (
    <div className="mf-raised space-y-4 p-4">
      <div className="relative flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-medium">{t('update.current')}</p>
          <p className="text-sm text-secondary">{current}</p>
        </div>
        <Button
          size="sm"
          variant="trough"
          loading={pending}
          disabled={!!target}
          onClick={() => request()}
        >
          <RefreshCw className="h-4 w-4" />
          {t('update.check')}
        </Button>
      </div>
      <p className="relative text-sm text-secondary">
        ghcr.io/zombieht/goeat:latest
      </p>
      <div className="relative space-y-3 text-sm" aria-live="polite">
        {target ? (
          <p>{t('update.started')}</p>
        ) : failed ? (
          <p className="text-danger">{t('update.interrupted')}</p>
        ) : check?.ok ? (
          check.hasUpdate ? (
            <>
              <p>{t('update.available', { v: check.latest.slice(0, 19) })}</p>
              <Button
                className="w-full"
                disabled={pending}
                onClick={() => setConfirming(true)}
              >
                <Download className="h-4 w-4" />
                {t('update.now')}
              </Button>
              <ConfirmDialog
                open={confirming}
                onOpenChange={setConfirming}
                title={t('update.now')}
                description={t('update.confirm')}
                confirmLabel={t('update.now')}
                variant="primary"
                loading={pending}
                onConfirm={() => request(check.latest)}
              />
            </>
          ) : (
            <p className="text-accent">{t('update.upToDate')}</p>
          )
        ) : (
          manual && <p>{t('update.reason.' + check.reason)}</p>
        )}
        {(manual || failed) && (
          <>
            <p className="font-medium">{t('update.manualTitle')}</p>
            <pre className="mf-inset overflow-x-auto rounded-xl p-3 text-xs">
              <code>docker compose pull &amp;&amp; docker compose up -d</code>
            </pre>
            <p className="text-secondary">{t('update.enableHint')}</p>
          </>
        )}
      </div>
    </div>
  )
}
