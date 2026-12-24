import { AppInstallProvider } from '@/components/install-app'
import type { Metadata, Viewport } from 'next'
import './globals.css'
import './kitchen.css'
import { I18nProvider } from '@/components/i18n-provider'
import { getLocale, getMessages } from '@/lib/i18n/server'

export const metadata: Metadata = {
  title: '饭搭子 · 家庭点菜',
  description: '可自部署到 NAS 的家庭点菜系统 · 让每一顿饭都充满期待',
  icons: {
    icon: [
      { url: '/favicon-32.png?v=cat', sizes: '32x32', type: 'image/png' },
      { url: '/logo.webp?v=cat', type: 'image/webp' },
    ],
    apple: '/apple-icon.png?v=cat',
  },
  appleWebApp: { capable: true, title: '饭搭子' },
  manifest: '/manifest.json',
}

export const viewport: Viewport = {
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f7f8f4' },
    { media: '(prefers-color-scheme: dark)', color: '#15171a' },
  ],
  width: 'device-width',
  initialScale: 1,
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const locale = await getLocale()
  const messages = getMessages(locale)
  return (
    <html lang={locale === 'zh' ? 'zh-CN' : 'en'}>
      <body className="min-h-dvh antialiased">
        <I18nProvider locale={locale} messages={messages}>
          <AppInstallProvider>{children}</AppInstallProvider>
        </I18nProvider>
      </body>
    </html>
  )
}
