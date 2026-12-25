'use client'

import { I18nProvider } from '@/components/i18n-provider'
import { zh } from '@/lib/i18n/zh'

export function ZhI18nProvider({ children }: { children: React.ReactNode }) {
  return (
    <I18nProvider locale="zh" messages={zh}>
      {children}
    </I18nProvider>
  )
}
