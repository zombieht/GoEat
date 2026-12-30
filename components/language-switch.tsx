'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Segmented } from '@/components/ui/segmented'
import { useToast } from '@/components/ui/toast'
import { useLocale, useT } from '@/components/i18n-provider'
import { setLocale } from '@/lib/actions/locale'
import type { Locale } from '@/lib/i18n/config'

export function LanguageSwitch({ className }: { className?: string }) {
  const locale = useLocale()
  const router = useRouter()
  const t = useT()
  const toast = useToast()
  const [pending, startTransition] = useTransition()

  const change = (l: Locale) => {
    if (pending || l === locale) return
    startTransition(async () => {
      try {
        await setLocale(l)
        router.refresh()
      } catch {
        toast.error(t('home.failed'))
      }
    })
  }

  return (
    <fieldset disabled={pending} className="contents">
      <Segmented<Locale>
        className={className}
        value={locale}
        onChange={change}
        layoutId="lang-switch"
        options={[
          { value: 'zh', label: '中文' },
          { value: 'en', label: 'EN' },
        ]}
      />
    </fieldset>
  )
}
