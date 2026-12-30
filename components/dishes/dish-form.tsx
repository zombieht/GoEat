'use client'

import { useState } from 'react'
import dynamic from 'next/dynamic'
import { Dialog, DialogTrigger } from '@/components/ui/dialog'
import type { Dish } from '@/lib/db/schema'

const DishFormModal = dynamic(
  () => import('./dish-form-modal').then((m) => m.DishFormModal),
  { loading: () => null },
)

/**
 * 菜品新增 / 编辑触发器，打开时按需加载表单。
 */
export function DishForm({
  mode,
  dish,
  children,
  open: openProp,
  onOpenChange,
  suggestedTags = [],
}: {
  mode: 'create' | 'edit'
  dish?: Dish
  /** 触发器；不传时由 open/onOpenChange 受控（整页只挂一个表单，避免每道菜一个实例） */
  children?: React.ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** 菜品库里已有的标签，作为快捷选项 */
  suggestedTags?: string[]
}) {
  const [openState, setOpenState] = useState(false)
  const open = openProp ?? openState
  const handleOpenChange = (next: boolean) => {
    setOpenState(next)
    onOpenChange?.(next)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      {children && <DialogTrigger asChild>{children}</DialogTrigger>}
      {open && (
        <DishFormModal
          mode={mode}
          dish={dish}
          onOpenChange={handleOpenChange}
          suggestedTags={suggestedTags}
        />
      )}
    </Dialog>
  )
}
