'use client'

import { CircleAlert, RotateCcw } from 'lucide-react'
import Link from 'next/link'
import { useT } from '@/components/i18n-provider'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'

export type PageErrorProps = {
  reset: () => void
  retry?: () => void
}

// retry 会同时重新请求服务端数据，避免只重置边界后再次渲染失败的结果。
export default function PageError({ reset, retry = reset }: PageErrorProps) {
  const t = useT()
  return (
    <EmptyState
      className="min-h-[60dvh]"
      icon={<CircleAlert aria-hidden="true" />}
      title={t('fallback.errorTitle')}
      description={t('fallback.errorDesc')}
      action={
        <div className="flex flex-wrap justify-center gap-3">
          <Button type="button" onClick={retry}>
            <RotateCcw className="size-4" aria-hidden="true" />
            {t('fallback.retry')}
          </Button>
          <Button asChild variant="secondary">
            <Link href="/">{t('fallback.goHome')}</Link>
          </Button>
        </div>
      }
    />
  )
}
