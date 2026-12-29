import { SearchX } from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { getT } from '@/lib/i18n/server'

export default async function NotFound() {
  const t = await getT()
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-6 py-16 text-center">
      <SearchX className="mb-5 size-12 text-accent" aria-hidden="true" />
      <h1 className="tracking-title text-2xl font-bold">
        {t('fallback.notFoundTitle')}
      </h1>
      <p className="mt-2 text-secondary">{t('fallback.notFoundDesc')}</p>
      <Button asChild className="mt-6">
        <Link href="/">{t('fallback.goHome')}</Link>
      </Button>
    </main>
  )
}
