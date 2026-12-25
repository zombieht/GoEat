'use client'

import dynamic from 'next/dynamic'
import type { Locale } from '@/lib/i18n/config'

// 使用 next/dynamic（默认 ssr: true）将中英词典拆分为独立客户端 chunk：
// 首屏 SSR 同步输出已翻译文本，浏览器只按当前语言加载并缓存单一词典 chunk，
// 同时避免 RootLayout 在每次 router.refresh() 的 RSC 响应中重复序列化全量文案。
const ZhProvider = dynamic(() =>
  import('./i18n-zh').then((m) => m.ZhI18nProvider),
)
const EnProvider = dynamic(() =>
  import('./i18n-en').then((m) => m.EnI18nProvider),
)

export function LocaleProvider({
  locale,
  children,
}: {
  locale: Locale
  children: React.ReactNode
}) {
  return locale === 'zh' ? (
    <ZhProvider>{children}</ZhProvider>
  ) : (
    <EnProvider>{children}</EnProvider>
  )
}
