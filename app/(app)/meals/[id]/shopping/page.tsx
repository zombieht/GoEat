import Link from 'next/link'
import { ChevronLeft } from 'lucide-react'
import { notFound, redirect } from 'next/navigation'
import { LiveSync } from '@/components/live-sync'
import { ShoppingList } from '@/components/meals/shopping-list'
import { requireUser } from '@/lib/auth/user'
import { getT } from '@/lib/i18n/server'
import { getMealShopping } from '@/lib/services/shopping'
import { pageRevision } from '@/lib/sync-server'

export default async function ShoppingPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  await requireUser()
  const { id } = await params
  const t = await getT()
  const version = pageRevision('shopping')
  const href = '/meals/' + encodeURIComponent(id)
  const res = getMealShopping(id)
  if (!res.ok) {
    if (res.code === 'mealNotFound') notFound()
    redirect(href)
  }
  const { mealTitle, mealType, items, missing } = res.value
  return (
    <div className="mx-auto max-w-2xl">
      <LiveSync view="shopping" version={version} />
      <Link
        href={href}
        className="mb-4 inline-flex items-center text-secondary"
      >
        <ChevronLeft size={18} />
        {mealTitle || t('meal.' + mealType)}
      </Link>
      <ShoppingList mealId={id} items={items} missing={missing} />
    </div>
  )
}
