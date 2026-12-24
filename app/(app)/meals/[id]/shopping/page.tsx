import { eq } from 'drizzle-orm'
import Link from 'next/link'
import { ChevronLeft } from 'lucide-react'
import { notFound, redirect } from 'next/navigation'
import { LiveSync } from '@/components/live-sync'
import { ShoppingList } from '@/components/meals/shopping-list'
import { requireUser } from '@/lib/auth/user'
import { db } from '@/lib/db/client'
import { shoppingItems } from '@/lib/db/schema'
import { getT } from '@/lib/i18n/server'
import { getMealDetail } from '@/lib/meals'
import { listPantry } from '@/lib/services/pantry'
import { getSettings } from '@/lib/settings'
import { shoppingList } from '@/lib/shopping'
import { pageRevision } from '@/lib/sync-server'
import { todayLocal } from '@/lib/time'

export default async function ShoppingPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  await requireUser()
  const { id } = await params
  const t = await getT()
  const version = pageRevision('shopping')
  const settings = getSettings()
  const href = '/meals/' + encodeURIComponent(id)
  if (!settings.shoppingEnabled) redirect(href)
  const detail = getMealDetail(id)
  if (!detail) notFound()
  if (detail.meal.status === 'cancelled') redirect(href)
  const { rows, missing } = shoppingList(
    detail.orders,
    listPantry(),
    todayLocal(settings.timezone),
  )
  const stored = db
    .select()
    .from(shoppingItems)
    .where(eq(shoppingItems.mealId, id))
    .all()
  const states = new Map(stored.map((s) => [s.key, s.state]))
  const items = rows.map((row) => ({
    ...row,
    state: states.get(row.key) ?? 'open',
  }))
  for (const s of stored) {
    if (s.label)
      items.push({
        name: s.label,
        key: s.key,
        state: s.state,
        sources: [],
        stock: [],
        unit: '',
        amount: null,
        need: null,
        uncertain: false,
      })
  }
  return (
    <div className="mx-auto max-w-2xl">
      <LiveSync view="shopping" version={version} />
      <Link
        href={href}
        className="mb-4 inline-flex items-center text-secondary"
      >
        <ChevronLeft size={18} />
        {detail.meal.title || t('meal.' + detail.meal.mealType)}
      </Link>
      <ShoppingList mealId={id} items={items} missing={missing} />
    </div>
  )
}
