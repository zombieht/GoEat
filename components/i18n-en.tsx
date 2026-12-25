'use client'

import { I18nProvider } from '@/components/i18n-provider'
import { en } from '@/lib/i18n/en'

export function EnI18nProvider({ children }: { children: React.ReactNode }) {
  return (
    <I18nProvider locale="en" messages={en}>
      {children}
    </I18nProvider>
  )
}
