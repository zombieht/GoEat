'use client'

import { CircleAlert, RotateCcw } from 'lucide-react'
import Link from 'next/link'
import { useLocale } from '@/components/i18n-provider'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'

export type PageErrorProps = {
  reset: () => void
  retry?: () => void
}

// retry 会同时重新请求服务端数据，避免只重置边界后再次渲染失败的结果。
export default function PageError({ reset, retry = reset }: PageErrorProps) {
  const zh = useLocale() === 'zh'
  return (
    <EmptyState
      className="min-h-[60dvh]"
      icon={<CircleAlert aria-hidden="true" />}
      title={zh ? '页面加载失败' : 'Couldn’t load this page'}
      description={
        zh ? '请重试，或先返回首页。' : 'Try again or go back to the home page.'
      }
      action={
        <div className="flex flex-wrap justify-center gap-3">
          <Button type="button" onClick={retry}>
            <RotateCcw className="size-4" aria-hidden="true" />
            {zh ? '重试' : 'Try again'}
          </Button>
          <Button asChild variant="secondary">
            <Link href="/">{zh ? '返回首页' : 'Go home'}</Link>
          </Button>
        </div>
      }
    />
  )
}
