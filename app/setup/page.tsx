import { BrandMark } from '@/components/brand-mark'
import Image from 'next/image'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowRight, BookOpen } from 'lucide-react'
import { isSetupNeeded } from '@/lib/auth/user'
import { getLocale } from '@/lib/i18n/server'
import recipes from '@/lib/catalog.json'
import { SetupForm } from './setup-form'

export const dynamic = 'force-dynamic'

export default async function SetupPage() {
  if (!isSetupNeeded()) redirect('/login')
  const zh = (await getLocale()) === 'zh'
  return (
    <main className="mx-auto flex min-h-dvh max-w-6xl flex-col items-center justify-center gap-8 px-6 py-8 md:flex-row md:gap-16">
      <section className="flex w-full max-w-lg flex-col items-center">
        <div className="flex items-center gap-3 text-3xl font-bold tracking-tight">
          <span className="grid h-[54px] w-[54px] place-items-center rounded-2xl bg-tint text-accent">
            <BrandMark size={44} />
          </span>
          {zh ? '饭搭子' : 'GoEat'}
        </div>
        <p className="mt-3 text-secondary">
          {zh
            ? '家人一起点菜，轮流掌勺。'
            : 'Order together and take turns cooking.'}
        </p>
        <Link
          href="/cookbook"
          className="group flex w-full flex-col items-center"
        >
          <div className="relative my-6 w-48 aspect-[1.45] md:my-12 md:w-full">
            {[2, 1, 0].map((i) => (
              <Image
                key={i}
                src={
                  process.env.NODE_ENV === 'production'
                    ? '/thumbnails/' + recipes[i].id + '-poster.webp'
                    : '/recipes/' + recipes[i].id + '.webp'
                }
                alt={recipes[i].name}
                width={770}
                height={1376}
                sizes="(min-width: 768px) 195px, 73px"
                unoptimized={process.env.NODE_ENV === 'production'}
                className={
                  'absolute h-auto w-[38%] rounded-xl border-4 border-white shadow-xl transition-transform group-hover:-translate-y-1 ' +
                  [
                    'left-[31%] -top-[3%]',
                    'left-[57%] top-[5%] rotate-12',
                    'left-[5%] top-[5%] -rotate-12',
                  ][i]
                }
              />
            ))}
          </div>
          <span className="mt-1 flex items-center gap-2 text-sm font-semibold text-accent">
            <BookOpen size={18} />
            {zh ? '先逛逛图解菜谱' : 'Explore recipes'}
            <ArrowRight size={17} />
          </span>
        </Link>
      </section>
      <SetupForm />
    </main>
  )
}
