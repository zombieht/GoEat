import { AppInstallProvider } from '@/components/install-app'
import { ToastProvider } from '@/components/ui/toast'
import type { Metadata, Viewport } from 'next'
import './globals.css'
import './kitchen.css'
import { LocaleProvider } from '@/components/i18n-loader'
import { getLocale } from '@/lib/i18n/server'

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale().catch(() => 'zh' as const)
  const zh = locale === 'zh'
  return {
    title: zh ? '饭搭子 · 家庭点菜' : 'GoEat · Family Meal Planner',
    description: zh
      ? '可自部署到 NAS 的家庭点菜系统 · 让每一顿饭都充满期待'
      : 'Self-hosted family meal planner for your NAS',
    icons: {
      icon: [
        { url: '/favicon-32.png?v=cat', sizes: '32x32', type: 'image/png' },
        { url: '/logo.webp?v=cat', type: 'image/webp' },
      ],
      apple: '/apple-icon.png?v=cat',
    },
    appleWebApp: { capable: true, title: zh ? '饭搭子' : 'GoEat' },
    manifest: '/manifest.json',
  }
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
  return (
    <html lang={locale === 'zh' ? 'zh-CN' : 'en'}>
      <body className="min-h-dvh antialiased">
        <LocaleProvider locale={locale}>
          <ToastProvider>
            <AppInstallProvider>{children}</AppInstallProvider>
          </ToastProvider>
        </LocaleProvider>
      </body>
    </html>
  )
}
