'use client'

import { useState, useTransition } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/components/ui/toast'
import { useT } from '@/components/i18n-provider'
import { updateFamilySettings } from '@/lib/actions/admin'

export function FamilySettings({
  shoppingEnabled: initShopping,
  familyName: initName,
  registrationOpen: initOpen,
  joinCode: initCode,
}: {
  shoppingEnabled: boolean
  familyName: string
  registrationOpen: boolean
  joinCode: string
}) {
  const [shoppingEnabled, setShoppingEnabled] = useState(initShopping)
  const [familyName, setFamilyName] = useState(initName)
  const [registrationOpen, setRegistrationOpen] = useState(initOpen)
  const [joinCode, setJoinCode] = useState(initCode)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, startTransition] = useTransition()
  const t = useT()
  const toast = useToast()

  const save = () => {
    setMsg(null)
    startTransition(async () => {
      try {
        const res = await updateFamilySettings({
          familyName,
          shoppingEnabled,
          registrationOpen,
          joinCode,
        })
        if (res.ok) {
          setMsg({ ok: true, text: t('common.saved') })
          toast.success(t('common.saved'))
        } else {
          setMsg({ ok: false, text: res.error })
          toast.error(res.error)
        }
      } catch {
        setMsg({ ok: false, text: t('home.failed') })
      }
    })
  }

  return (
    <div className="mf-raised space-y-4 p-4">
      <div>
        <Label>{t('setup.familyName')}</Label>
        <Input
          value={familyName}
          maxLength={20}
          onChange={(e) => setFamilyName(e.target.value)}
        />
      </div>

      <div className="flex items-center justify-between">
        <div>
          <p className="relative text-[15px] text-ink">{t('admin.allowReg')}</p>
          <p className="relative text-xs text-secondary">
            {t('admin.allowRegDesc')}
          </p>
        </div>
        <Switch
          label={t('admin.allowReg')}
          checked={registrationOpen}
          onChange={setRegistrationOpen}
        />
      </div>

      <div>
        <Label>{t('admin.joinCode')}</Label>
        <Input
          value={joinCode}
          placeholder={t('admin.joinCodePh')}
          onChange={(e) => setJoinCode(e.target.value)}
        />
      </div>

      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[15px] text-ink">{t('shopping.title')}</p>
          <p className="text-xs text-secondary">{t('shopping.description')}</p>
        </div>
        <Switch
          label={t('shopping.title')}
          checked={shoppingEnabled}
          onChange={setShoppingEnabled}
        />
      </div>
      <div className="flex items-center gap-3">
        <Button loading={pending} onClick={save}>
          {t('admin.saveSettings')}
        </Button>
        {msg && (
          <span
            role={msg.ok ? 'status' : 'alert'}
            className={msg.ok ? 'text-sm text-accent' : 'text-sm text-danger'}
          >
            {msg.text}
          </span>
        )}
      </div>
    </div>
  )
}
