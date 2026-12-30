import { redirect } from 'next/navigation'
import { isSetupNeeded, listMembers, getCurrentUser } from '@/lib/auth/user'
import { getSettings } from '@/lib/settings'
import { BrandMark } from '@/components/brand-mark'
import { LanguageSwitch } from '@/components/language-switch'
import { getT } from '@/lib/i18n/server'
import { LoginForm } from './login-form'

export const dynamic = 'force-dynamic'

export default async function LoginPage() {
  if (isSetupNeeded()) redirect('/setup')
  // 已登录且用户存在 → 进首页（在页面里校验，避免 proxy 层死循环）
  if (await getCurrentUser()) redirect('/home')
  const s = getSettings()
  const t = await getT()
  const members = listMembers().map((m) => ({
    id: m.id,
    name: m.name,
    avatarPath: m.avatarPath,
  }))
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="kitchen-header">
        <div>
          <div className="flex items-center gap-2.5 text-2xl font-black text-accent">
            <BrandMark size={36} />
            {t('app.name')}
          </div>
          <LanguageSwitch className="w-36" />
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center px-4 py-5 sm:py-10">
        <LoginForm
          familyName={s.familyName}
          registrationOpen={s.registrationOpen}
          hasJoinCode={!!s.joinCode}
          members={members}
        />
      </main>
    </div>
  )
}
