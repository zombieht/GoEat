'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  KeyRound,
  Shield,
  ShieldOff,
  UserMinus,
  type LucideIcon,
} from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { List, Row } from '@/components/ui/list'
import { useToast } from '@/components/ui/toast'
import { useT } from '@/components/i18n-provider'
import {
  removeMember,
  resetMemberPin,
  setMemberAdmin,
  type ActionResult,
} from '@/lib/actions/admin'

type Member = {
  id: string
  name: string
  avatarPath: string | null
  isAdmin: boolean
}

function MemberAction({
  icon: Icon,
  label,
  name,
  disabled,
  onClick,
  danger,
}: {
  icon: LucideIcon
  label: string
  name: string
  disabled: boolean
  onClick: () => void
  danger?: boolean
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={label}
      aria-label={`${label} · ${name}`}
      onClick={onClick}
      className="flex h-9 w-9 items-center justify-center rounded-xl text-secondary disabled:opacity-50"
    >
      <Icon
        aria-hidden="true"
        size={18}
        className={danger ? 'text-danger' : undefined}
      />
    </button>
  )
}

export function MembersManager({
  members,
  meId,
}: {
  members: Member[]
  meId: string
}) {
  const router = useRouter()
  const t = useT()
  const toast = useToast()
  const [pending, startTransition] = useTransition()
  const [target, setTarget] = useState<Member | null>(null)

  const [removal, setRemoval] = useState<Member | null>(null)
  const run = (action: () => Promise<ActionResult>, success: string) =>
    startTransition(async () => {
      try {
        const result = await action()
        if (!result.ok) {
          toast.error(result.error)
          return
        }
        setRemoval(null)
        setTarget(null)
        toast.success(success)
        router.refresh()
      } catch {
        toast.error(t('err.saveFailed'))
      }
    })

  return (
    <>
      <List>
        {members.map((m) => (
          <Row
            key={m.id}
            chevron={false}
            leading={
              <Avatar
                name={m.name}
                src={m.avatarPath ? `/api/uploads/${m.avatarPath}` : null}
                size={38}
              />
            }
            title={
              <span className="flex items-center gap-2">
                <span className="truncate">{m.name}</span>
                {m.isAdmin && (
                  <Badge className="shrink-0" tone="accent">
                    {t('me.admin')}
                  </Badge>
                )}
                {m.id === meId && (
                  <span className="text-xs font-normal text-secondary">
                    {t('members.me')}
                  </span>
                )}
              </span>
            }
            trailing={
              m.id !== meId && (
                <span className="flex items-center gap-1">
                  <MemberAction
                    icon={m.isAdmin ? ShieldOff : Shield}
                    label={t(
                      m.isAdmin ? 'members.unsetAdmin' : 'members.setAdmin',
                    )}
                    name={m.name}
                    disabled={pending}
                    onClick={() =>
                      run(
                        () => setMemberAdmin(m.id, !m.isAdmin),
                        t('members.roleUpdated', { name: m.name }),
                      )
                    }
                  />
                  <MemberAction
                    icon={KeyRound}
                    label={t('members.resetPin')}
                    name={m.name}
                    disabled={pending}
                    onClick={() => setTarget(m)}
                  />
                  <MemberAction
                    icon={UserMinus}
                    label={t('members.remove')}
                    name={m.name}
                    disabled={pending}
                    danger
                    onClick={() => setRemoval(m)}
                  />
                </span>
              )
            }
          />
        ))}
      </List>
      {removal && (
        <ConfirmDialog
          open
          onOpenChange={() => setRemoval(null)}
          title={t('members.remove')}
          description={t('members.removeConfirm', { name: removal.name })}
          confirmLabel={t('members.remove')}
          loading={pending}
          onConfirm={() =>
            run(
              () => removeMember(removal.id),
              t('members.removed', { name: removal.name }),
            )
          }
        />
      )}
      <Dialog
        open={!!target}
        onOpenChange={(open) => {
          if (!open && !pending) setTarget(null)
        }}
      >
        {target && (
          <DialogContent
            title={t('members.resetTitle', { name: target.name })}
            aria-describedby="reset-pin-hint"
          >
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault()
                if (pending) return
                const pin = String(new FormData(event.currentTarget).get('pin'))
                run(
                  () => resetMemberPin(target.id, pin),
                  t('members.pinReset', { name: target.name }),
                )
              }}
            >
              <p id="reset-pin-hint" className="text-sm text-secondary">
                {t('members.resetHint')}
              </p>
              <Input
                name="pin"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                aria-label={t('changepw.new')}
                pattern="[0-9]{6}"
                maxLength={6}
                required
                disabled={pending}
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => setTarget(null)}
                >
                  {t('common.cancel')}
                </Button>
                <Button type="submit" loading={pending}>
                  {t('members.resetPin')}
                </Button>
              </div>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </>
  )
}
