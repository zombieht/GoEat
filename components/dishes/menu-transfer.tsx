'use client'

import { useState } from 'react'
import dynamic from 'next/dynamic'
import { Ellipsis } from 'lucide-react'
import { Dialog, DialogTrigger } from '@/components/ui/dialog'
import { useT } from '@/components/i18n-provider'

const MenuTransferModal = dynamic(
  () => import('./menu-transfer-modal').then((m) => m.MenuTransferModal),
  { loading: () => null },
)

/** 菜单导入 / 导出触发按钮（弹窗主体按需懒加载） */
export function MenuTransfer({ dishCount }: { dishCount: number }) {
  const t = useT()
  // 首次打开后保留上传任务和结果，关闭时由 Radix 卸载弹窗 DOM。
  const [activated, setActivated] = useState(false)

  return (
    <Dialog
      onOpenChange={(open) => {
        if (open) setActivated(true)
      }}
    >
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label={t('transfer.title')}
          className="mf-outline flex h-9 w-9 items-center justify-center rounded-full text-secondary"
        >
          <Ellipsis className="h-[18px] w-[18px]" />
        </button>
      </DialogTrigger>
      {activated && <MenuTransferModal dishCount={dishCount} />}
    </Dialog>
  )
}
