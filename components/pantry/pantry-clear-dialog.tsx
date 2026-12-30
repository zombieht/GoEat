'use client'

import { useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { useT } from '@/components/i18n-provider'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { useToast } from '@/components/ui/toast'
import { clearPantry } from '@/lib/actions/pantry'
import type { PantryItem } from '@/lib/db/schema'
import {
  expiryState,
  PANTRY_LOCATIONS,
  type PantryLocation,
} from '@/lib/pantry'
import type { ClearPantryScope } from '@/lib/services/pantry'

export function PantryClearDialog({
  items,
  today,
  flush,
  onClose,
}: {
  items: PantryItem[]
  today: string
  flush: () => Promise<void>
  onClose: () => void
}) {
  const t = useT()
  const toast = useToast()
  const [selected, setSelected] = useState<PantryLocation[]>([])
  const [confirm, setConfirm] = useState<'locations' | 'all' | null>(null)
  const [busy, setBusy] = useState(false)

  const counts = { fridge: 0, freezer: 0, pantry: 0 }
  let stale = 0
  for (const item of items) {
    counts[item.location]++
    if (
      item.quantity === 0 ||
      expiryState(item.expiresOn, today).state === 'expired'
    )
      stale++
  }
  const locations = selected.filter((loc) => counts[loc] > 0)
  const n =
    confirm === 'all'
      ? items.length
      : locations.reduce((sum, loc) => sum + counts[loc], 0)

  async function clear(scope: ClearPantryScope) {
    setBusy(true)
    try {
      await flush()
      const result = await clearPantry(scope)
      if (!result.ok) return toast.error(result.error)
      onClose()
      toast.success(t('pantry.clearSuccess', { n: result.deleted }))
    } catch {
      toast.error(t('home.failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent
        title={t('pantry.clearTitle')}
        aria-describedby={undefined}
        bottomSheet
        className="max-h-[90dvh] overflow-y-auto"
      >
        {confirm ? (
          <>
            <div
              role="alert"
              className="flex items-start gap-3 rounded-2xl bg-danger/10 p-4 text-danger"
            >
              <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" />
              <div>
                <p className="font-semibold">
                  {confirm === 'all'
                    ? t('pantry.clearConfirmAll', { n })
                    : t('pantry.clearConfirmLocations', {
                        locations: locations
                          .map((loc) => t(`pantry.loc.${loc}`))
                          .join(t('common.listSep')),
                        n,
                      })}
                </p>
                <p className="mt-1 text-sm">{t('pantry.clearWarning')}</p>
              </div>
            </div>
            <div className="mt-5 flex gap-3">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => setConfirm(null)}
              >
                {t('common.back')}
              </Button>
              <Button
                variant="danger"
                className="flex-1"
                disabled={!n}
                loading={busy}
                onClick={() =>
                  clear(
                    confirm === 'all'
                      ? { mode: 'all' }
                      : { mode: 'locations', locations },
                  )
                }
              >
                {t('pantry.clearDelete', { n })}
              </Button>
            </div>
          </>
        ) : (
          <div className="space-y-5">
            <Button
              className="w-full"
              disabled={!stale}
              loading={busy}
              onClick={() => clear({ mode: 'stale' })}
            >
              {stale
                ? t('pantry.clearStale', { n: stale })
                : t('pantry.clearNone')}
            </Button>
            <fieldset disabled={busy} className="min-w-0">
              <legend className="mb-3 text-sm font-semibold text-ink">
                {t('pantry.clearLocations')}
              </legend>
              <div className="mb-3 flex flex-wrap gap-2">
                {PANTRY_LOCATIONS.map((loc) => {
                  const active = locations.includes(loc)
                  return (
                    <Button
                      key={loc}
                      size="sm"
                      variant={active ? 'primary' : 'trough'}
                      className="flex-1 rounded-full px-2"
                      aria-pressed={active}
                      disabled={!counts[loc]}
                      onClick={() =>
                        setSelected(
                          active
                            ? locations.filter((l) => l !== loc)
                            : [...locations, loc],
                        )
                      }
                    >
                      {t(`pantry.loc.${loc}`)} · {counts[loc]}
                    </Button>
                  )
                })}
              </div>
              <Button
                variant="secondary"
                className="w-full"
                disabled={!n}
                onClick={() => setConfirm('locations')}
              >
                {t('pantry.clearSelected', { n })}
              </Button>
            </fieldset>
            <div className="border-t border-ink/10 pt-3">
              <Button
                variant="ghost"
                className="w-full text-danger hover:text-danger"
                disabled={busy || !items.length}
                onClick={() => setConfirm('all')}
              >
                {t('pantry.clearAll', { n: items.length })}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
