import { SearchX } from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { getLocale } from '@/lib/i18n/server'

export default async function NotFound() {
  const zh = (await getLocale()) === 'zh'
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-6 py-16 text-center">
      <SearchX className="mb-5 size-12 text-accent" aria-hidden="true" />
      <h1 className="tracking-title text-2xl font-bold">
        {zh ? '404 · 找不到这个页面' : '404 · Page not found'}
      </h1>
      <p className="mt-2 text-secondary">
        {zh
          ? '链接可能已失效，或页面已被移除。'
          : 'The link may be outdated or the page may have been removed.'}
      </p>
      <Button asChild className="mt-6">
        <Link href="/">{zh ? '返回首页' : 'Go home'}</Link>
      </Button>
    </main>
  )
}
