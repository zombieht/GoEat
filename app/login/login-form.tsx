'use client'

import { unstable_rethrow } from 'next/navigation'
import { useState, useTransition } from 'react'
import styles from './login.module.css'
import { ChevronRight, House, ArrowLeftRight } from 'lucide-react'
import { Segmented } from '@/components/ui/segmented'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Avatar } from '@/components/ui/avatar'
import { PinPad } from '@/components/auth/pin-pad'
import { useT } from '@/components/i18n-provider'
import { login, register } from '@/lib/actions/auth'

type Mode = 'login' | 'register'
type Member = { id: string; name: string; avatarPath: string | null }

export function LoginForm({
  familyName,
  registrationOpen,
  hasJoinCode,
  members,
}: {
  familyName: string
  registrationOpen: boolean
  hasJoinCode: boolean
  members: Member[]
}) {
  const t = useT()
  const [mode, setMode] = useState<Mode>('login')
  const [selected, setSelected] = useState<Member | null>(null)
  const [name, setName] = useState('')
  const [joinCode, setJoinCode] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  const reset = () => {
    setPin('')
    setError('')
  }

  const switchMode = (m: Mode) => {
    if (pending || m === mode) return
    setMode(m)
    setSelected(null)
    setName('')
    setJoinCode('')
    reset()
  }

  const submit = (finalPin: string) => {
    if (pending) return
    if (mode === 'register') {
      if (!name.trim()) return setError(t('login.errName'))
      if (hasJoinCode && !joinCode.trim()) return setError(t('err.badJoinCode'))
    }
    setError('')
    startTransition(async () => {
      try {
        const res =
          mode === 'login'
            ? await login({ name: selected!.name, pin: finalPin })
            : await register({ name, pin: finalPin, joinCode })
        if (res && !res.ok) {
          setError(res.error)
          setPin('')
        }
      } catch (error) {
        unstable_rethrow(error)
        setError(t('home.failed'))
        setPin('')
      }
    })
  }

  const enteringPin = !!selected || mode === 'register'
  const compact = members.length > 3
  return (
    <div className={styles.panel} data-entry={enteringPin}>
      <section className={styles.welcome}>
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold">
            <House size={17} className="shrink-0" />
            <span className="truncate">{familyName}</span>
          </p>
          <h1>{t('login.welcome')}</h1>
          <p className={styles.invite}>{t('login.invite')}</p>
        </div>
      </section>

      <section className={styles.form} aria-busy={pending}>
        {registrationOpen && !selected && (
          <Segmented<Mode>
            className="mb-6 w-full"
            layoutId="login-mode"
            value={mode}
            onChange={switchMode}
            options={[
              { value: 'login', label: t('login.login') },
              { value: 'register', label: t('login.register') },
            ]}
          />
        )}

        {mode === 'login' &&
          (!selected ? (
            <>
              <h2 className={styles.title}>{t('login.subLogin')}</h2>
              <div className={styles.members} data-grid={compact}>
                {members.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSelected(m)
                      reset()
                    }}
                    className="mf-pressable"
                  >
                    <Avatar
                      name={m.name}
                      src={m.avatarPath ? '/api/uploads/' + m.avatarPath : null}
                      size={48}
                    />
                    <span className="max-w-full truncate">{m.name}</span>
                    {!compact && (
                      <ChevronRight
                        size={19}
                        className="ml-auto shrink-0 text-accent"
                      />
                    )}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="mb-5 flex w-full items-center gap-3">
                <Avatar
                  name={selected.name}
                  src={
                    selected.avatarPath
                      ? '/api/uploads/' + selected.avatarPath
                      : null
                  }
                  size={46}
                />
                <span className="min-w-0 flex-1 truncate text-lg font-semibold">
                  {selected.name}
                </span>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    setSelected(null)
                    reset()
                  }}
                  className="inline-flex items-center gap-1.5 py-2 text-sm font-medium text-accent"
                >
                  <ArrowLeftRight size={15} />
                  {t('login.switchUser')}
                </button>
              </div>
              <h2 className={styles.title}>{t('login.enterPin')}</h2>
              <PinPad
                disabled={pending}
                value={pin}
                onChange={setPin}
                onComplete={submit}
                error={!!error}
              />
            </>
          ))}

        {/* 注册：输入新昵称 + 密码 */}
        {mode === 'register' && (
          <form
            className="w-full"
            noValidate
            onSubmit={(e) => {
              e.preventDefault()
              if (pin.length === 6) submit(pin)
            }}
          >
            <div className="mb-4 w-full space-y-3">
              <div>
                <Label htmlFor="register-nickname">{t('login.nickname')}</Label>
                <Input
                  id="register-nickname"
                  name="nickname"
                  autoComplete="username"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  enterKeyHint={hasJoinCode ? 'next' : 'done'}
                  disabled={pending}
                  required
                  aria-invalid={!!error || undefined}
                  aria-describedby={error ? 'login-status' : undefined}
                  value={name}
                  maxLength={12}
                  onChange={(e) => {
                    setName(e.target.value)
                    if (error) setError('')
                  }}
                />
              </div>
              {hasJoinCode && (
                <div>
                  <Label htmlFor="register-join-code">
                    {t('login.joinCode')}
                  </Label>
                  <Input
                    id="register-join-code"
                    name="joinCode"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    enterKeyHint="done"
                    disabled={pending}
                    required
                    value={joinCode}
                    onChange={(e) => {
                      setJoinCode(e.target.value)
                      if (error) setError('')
                    }}
                  />
                </div>
              )}
            </div>
            <h2 className={styles.title}>{t('login.subRegister')}</h2>
            <PinPad
              disabled={pending}
              value={pin}
              onChange={setPin}
              onComplete={submit}
              error={!!error}
            />
            {pin.length === 6 && !pending && (
              <Button className="mt-3 w-full" type="submit">
                {t('login.register')}
              </Button>
            )}
          </form>
        )}

        <div
          id="login-status"
          role="status"
          className="text-center text-sm text-danger"
        >
          {pending ? (
            <span className="text-secondary">{t('common.wait')}</span>
          ) : (
            error
          )}
        </div>
      </section>
    </div>
  )
}
