'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  ChefHat,
  CookingPot,
  CheckCircle2,
  X,
  Trash2,
  Undo2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { useToast } from '@/components/ui/toast'
import { useLocale, useT } from '@/components/i18n-provider'
import { toggleCook, setMealStatus, deleteMeal } from '@/lib/actions/meals'
import { FinishMealDialog } from './finish-meal-dialog'
import {
  finishMealWithConsume,
  getMealConsumeSuggestions,
} from '@/lib/actions/meal-consume'
import type { ConsumeSuggestion } from '@/lib/meal-pantry-consume'
import type { Meal } from '@/lib/db/schema'

function useRun() {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const run = (fn: () => Promise<unknown>) =>
    startTransition(async () => {
      await fn()
      router.refresh()
    })
  return { pending, run, router }
}

/** 「我来做这顿」——放在信息卡里，和「谁掌勺」挨在一起 */
export function CookButton({
  meal,
  isCook,
  hasCook,
}: {
  meal: Meal
  isCook: boolean
  hasCook: boolean
}) {
  const t = useT()
  const { pending, run } = useRun()
  if (meal.status === 'cancelled' || meal.status === 'done') return null
  return (
    <Button
      size="sm"
      variant={isCook || hasCook ? 'secondary' : 'primary'}
      loading={pending}
      onClick={() => run(() => toggleCook(meal.id))}
      className="shrink-0"
    >
      {!isCook && <ChefHat className="h-4 w-4" />}
      {isCook
        ? t('controls.uncookShort')
        : hasCook
          ? t('controls.takeOver')
          : t('controls.cookShort')}
    </Button>
  )
}

/** 掌勺人推进饭局状态的主操作（截止开做 / 做好了） */
export function StatusAction({
  meal,
  canManage,
  beforeClose,
}: {
  meal: Meal
  canManage: boolean
  beforeClose: () => Promise<boolean>
}) {
  const t = useT()
  const toast = useToast()
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [suggestions, setSuggestions] = useState<ConsumeSuggestion[]>([])
  const run = (action: () => Promise<void>) =>
    startTransition(async () => {
      try {
        await action()
      } catch {
        toast.error(t('err.saveFailed'))
      }
    })

  async function finish(items: ConsumeSuggestion[]) {
    const result = await finishMealWithConsume(
      meal.id,
      items.map(({ pantryId, nextQuantity }) => ({ pantryId, nextQuantity })),
    )
    if (!result.ok) {
      toast.error(result.error)
      return
    }
    setSuggestions([])
    toast.success(
      result.updated
        ? t('consume.done', { n: result.updated })
        : t('consume.finishOnly'),
    )
    router.refresh()
  }

  if (!canManage) return null
  if (meal.status === 'ordering')
    return (
      <Button
        variant="tonal"
        className="w-full"
        loading={pending}
        onClick={() =>
          run(async () => {
            if (!(await beforeClose())) return
            const result = await setMealStatus(meal.id, 'cooking')
            if (!result.ok) toast.error(result.error)
            else router.refresh()
          })
        }
      >
        <CookingPot className="h-4 w-4" />
        {t('controls.startCooking')}
      </Button>
    )
  if (meal.status === 'cooking')
    return (
      <>
        <Button
          className="w-full"
          loading={pending}
          onClick={() =>
            run(async () => {
              const result = await getMealConsumeSuggestions(meal.id)
              if (!result.ok) toast.error(result.error)
              else if (result.suggestions.length)
                setSuggestions(result.suggestions)
              else await finish([])
            })
          }
        >
          <CheckCircle2 className="h-4 w-4" />
          {t('controls.finish')}
        </Button>
        {suggestions.length > 0 && (
          <FinishMealDialog
            suggestions={suggestions}
            pending={pending}
            onClose={() => setSuggestions([])}
            onFinish={(items) => run(() => finish(items))}
          />
        )}
      </>
    )
  return null
}

/** 次要的管理操作：取消 / 恢复 / 删除，放在页面底部，避免和点菜抢位置 */
export function MealManage({
  meal,
  canManage,
  canDelete,
  reopenTime,
}: {
  meal: Meal
  canManage: boolean
  canDelete: boolean
  reopenTime?: string
}) {
  const t = useT()
  const zh = useLocale() === 'zh'
  const toast = useToast()
  const { pending, run, router } = useRun()
  const [confirmAction, setConfirmAction] = useState<
    'cancel' | 'delete' | null
  >(null)
  const canCancel =
    canManage && (meal.status === 'ordering' || meal.status === 'cooking')
  const canReopen =
    canManage && (meal.status === 'cancelled' || Boolean(reopenTime))
  if (!canCancel && !canReopen && !canDelete) return null

  return (
    <>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm text-secondary">
        {canReopen && (
          <button
            type="button"
            className="mf-tonal mf-pressable inline-flex min-h-11 w-full flex-wrap items-center justify-center gap-1.5 rounded-2xl px-3 py-2 font-semibold text-accent"
            disabled={pending}
            onClick={() =>
              run(async () => {
                const result = await setMealStatus(
                  meal.id,
                  'ordering',
                  meal.status,
                )
                if (!result.ok) toast.error(result.error)
                else
                  toast.success(
                    t(reopenTime ? 'controls.reopened' : 'controls.restored'),
                  )
              })
            }
          >
            <Undo2 className="h-4 w-4" />
            {t(
              meal.status === 'cancelled'
                ? 'controls.reopen'
                : 'controls.reopenOrder',
            )}
            {reopenTime && (
              <span className="text-xs font-normal text-secondary">
                {reopenTime}
              </span>
            )}
          </button>
        )}
        {canCancel && (
          <button
            type="button"
            className="inline-flex items-center gap-1.5 py-2"
            onClick={() => setConfirmAction('cancel')}
          >
            <X className="h-4 w-4" />
            {t('controls.cancelMeal')}
          </button>
        )}
        {canDelete && (
          <button
            type="button"
            className="inline-flex items-center gap-1.5 py-2 text-danger/80"
            onClick={() => setConfirmAction('delete')}
          >
            <Trash2 className="h-4 w-4" />
            {t('controls.deleteMeal')}
          </button>
        )}
      </div>

      {confirmAction && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !pending) setConfirmAction(null)
          }}
        >
          <DialogContent
            bottomSheet
            title={
              confirmAction === 'delete'
                ? t('controls.deleteMeal')
                : t('controls.cancelMeal')
            }
          >
            <p className="mb-4 text-sm text-secondary">
              {confirmAction === 'delete'
                ? t('controls.deleteConfirm')
                : t('controls.cancelConfirm')}
            </p>
            <div className="grid gap-2">
              <Button
                variant="danger"
                loading={pending}
                onClick={() => {
                  const action = confirmAction
                  run(async () => {
                    if (action === 'delete') {
                      await deleteMeal(meal.id)
                      setConfirmAction(null)
                      toast.success(zh ? '饭局已删除' : 'Meal deleted')
                      router.push('/meals')
                    } else {
                      await setMealStatus(meal.id, 'cancelled')
                      setConfirmAction(null)
                      toast.success(zh ? '饭局已取消' : 'Meal cancelled')
                    }
                  })
                }}
              >
                {confirmAction === 'delete'
                  ? t('controls.deleteMeal')
                  : t('controls.cancelMeal')}
              </Button>
              <Button
                variant="ghost"
                disabled={pending}
                onClick={() => setConfirmAction(null)}
              >
                {t('common.cancel')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
