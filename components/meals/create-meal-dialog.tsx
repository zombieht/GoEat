'use client'

import { useState } from 'react'
import dynamic from 'next/dynamic'
import { Dialog, DialogTrigger } from '@/components/ui/dialog'

const CreateMealModal = dynamic(
  () => import('./create-meal-modal').then((m) => m.CreateMealModal),
  { loading: () => null },
)

/** 新建饭局触发器壳子（弹窗主体点击后再按需懒加载） */
export function CreateMealDialog({
  children,
  today,
  tomorrow,
  planTomorrow = false,
}: {
  children: React.ReactNode
  today: string
  tomorrow: string
  planTomorrow?: boolean
}) {
  const [open, setOpen] = useState(false)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      {open && (
        <CreateMealModal
          today={today}
          tomorrow={tomorrow}
          planTomorrow={planTomorrow}
          onOpenChange={setOpen}
        />
      )}
    </Dialog>
  )
}
