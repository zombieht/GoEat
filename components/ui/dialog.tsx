'use client'

import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { useT } from '@/components/i18n-provider'
import { useHistoryDismiss } from './use-history-dismiss'
import { cn } from '@/lib/utils'

export const Dialog = DialogPrimitive.Root
export const DialogTrigger = DialogPrimitive.Trigger
export const DialogClose = DialogPrimitive.Close

export const DialogContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    title?: string
    bottomSheet?: boolean
    onRequestClose?: () => void
  }
>(
  (
    { className, children, title, bottomSheet, onRequestClose, ...props },
    ref,
  ) => {
    return (
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="mf-overlay fixed inset-0 z-50 bg-black/30" />
        <DialogPrimitive.Content
          ref={ref}
          className={cn(
            'mf-sheet fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[90dvh] max-w-md overflow-y-auto overscroll-contain rounded-t-[28px] border border-[var(--mf-border)] bg-base p-5 pb-[calc(env(safe-area-inset-bottom)+20px)] shadow-[0_-4px_16px_rgba(var(--mf-shadow)/0.14)]',
            !bottomSheet &&
              'sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 sm:rounded-[28px]',
            bottomSheet && 'mf-bottom-sheet',
            className,
          )}
          {...props}
          asChild
        >
          <DialogPanel onRequestClose={onRequestClose}>
            <div
              aria-hidden="true"
              className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-trough sm:hidden"
            />
            {title && (
              <DialogPrimitive.Title className="mb-4 pr-10 text-lg font-semibold text-ink">
                {title}
              </DialogPrimitive.Title>
            )}
            {children}
          </DialogPanel>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    )
  },
)
DialogContent.displayName = 'DialogContent'

// Portal 关闭时外层组件仍可能挂载，退出动画期间面板也尚未卸载。
function DialogPanel({
  children,
  onRequestClose,
  ...props
}: React.ComponentPropsWithRef<'div'> & {
  'data-state'?: string
  onRequestClose?: () => void
}) {
  const t = useT()
  const Close = onRequestClose ? 'button' : DialogPrimitive.Close
  const closeRef = React.useRef<HTMLButtonElement>(null)
  useHistoryDismiss(props['data-state'] === 'open', () =>
    closeRef.current?.click(),
  )
  return (
    <div {...props}>
      {children}
      <Close
        ref={closeRef}
        type="button"
        onClick={onRequestClose}
        aria-label={t('common.close')}
        className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full bg-surface text-secondary hover:text-ink"
      >
        <X aria-hidden="true" className="h-5 w-5" />
      </Close>
    </div>
  )
}
