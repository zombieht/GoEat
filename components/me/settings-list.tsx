'use client'

import { useState, useTransition } from 'react'
import { unstable_rethrow } from 'next/navigation'
import { useToast } from '@/components/ui/toast'
import dynamic from 'next/dynamic'
import { Languages, KeyRound, Settings, LogOut, Plug } from 'lucide-react'
import { List, Row } from '@/components/ui/list'
import { IconChip } from '@/components/ui/icon-chip'
import { LanguageSwitch } from '@/components/language-switch'
import { useT } from '@/components/i18n-provider'
import { logout } from '@/lib/actions/auth'

const ChangePassword = dynamic(
  () => import('@/components/me/change-password').then((m) => m.ChangePassword),
  { loading: () => null },
)

export function SettingsList({ isAdmin }: { isAdmin: boolean }) {
  const t = useT()
  const [pwOpen, setPwOpen] = useState(false)
  const toast = useToast()
  const [pending, startTransition] = useTransition()

  return (
    <>
      <List>
        <Row
          leading={
            <IconChip>
              <Languages />
            </IconChip>
          }
          title={t('me.language')}
          trailing={<LanguageSwitch className="w-[136px]" />}
          chevron={false}
        />
        <Row
          leading={
            <IconChip>
              <KeyRound />
            </IconChip>
          }
          title={t('me.changePassword')}
          onClick={() => setPwOpen(true)}
        />
        <Row
          leading={
            <IconChip>
              <Plug />
            </IconChip>
          }
          title={t('api.title')}
          href="/me/api"
          prefetch
        />
        {isAdmin && (
          <Row
            leading={
              <IconChip>
                <Settings />
              </IconChip>
            }
            title={t('me.familyAdmin')}
            href="/admin"
            prefetch
          />
        )}
        <fieldset className="contents" disabled={pending}>
          <Row
            leading={
              <IconChip tone="danger">
                <LogOut />
              </IconChip>
            }
            title={<span className="text-danger">{t('me.logout')}</span>}
            onClick={() => {
              if (pending) return
              startTransition(async () => {
                try {
                  await logout()
                } catch (error) {
                  unstable_rethrow(error)
                  toast.error(t('home.failed'))
                }
              })
            }}
            chevron={false}
          />
        </fieldset>
      </List>

      {pwOpen && <ChangePassword open onOpenChange={setPwOpen} />}
    </>
  )
}
