'use client'

import { unstable_rethrow } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { PinPad } from '@/components/auth/pin-pad'
import { LanguageSwitch } from '@/components/language-switch'
import { useT } from '@/components/i18n-provider'
import { setupAdmin } from '@/lib/actions/auth'

export function SetupForm() {
  const [step, setStep] = useState<'info' | 'pin'>('info')
  const [familyName, setFamilyName] = useState('')
  const [name, setName] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const t = useT()

  const next = () => {
    setError('')
    if (!name.trim()) return setError(t('setup.errName'))
    setStep('pin')
  }

  const submit = (finalPin: string) => {
    if (pending) return
    setError('')
    startTransition(async () => {
      try {
        const res = await setupAdmin({ familyName, name, pin: finalPin })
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

  return (
    <div className="flex w-full max-w-sm flex-col items-center md:rounded-3xl md:bg-surface md:p-8 md:shadow-lg">
      <h1 className="tracking-title text-xl font-bold text-ink">
        {t('setup.welcome')}
      </h1>
      <p className="mt-1 mb-7 text-center text-sm text-secondary">
        {step === 'info' ? t('setup.step1') : t('setup.step2')}
      </p>

      {step === 'info' ? (
        <form
          className="w-full space-y-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            next()
          }}
        >
          <div>
            <Label htmlFor="familyName">{t('setup.familyName')}</Label>
            <Input
              id="familyName"
              name="familyName"
              autoComplete="organization"
              enterKeyHint="next"
              placeholder={t('setup.familyNamePh')}
              value={familyName}
              maxLength={20}
              onChange={(e) => setFamilyName(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="name">{t('setup.yourName')}</Label>
            <Input
              id="name"
              name="name"
              autoComplete="nickname"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="next"
              required
              aria-invalid={!!error || undefined}
              aria-describedby={error ? 'setup-error' : undefined}
              placeholder={t('setup.yourNamePh')}
              value={name}
              maxLength={12}
              onChange={(e) => {
                setName(e.target.value)
                if (error) setError('')
              }}
            />
          </div>
          <Button type="submit" className="mt-2 w-full" size="lg">
            {t('setup.next')}
          </Button>
          {error && (
            <p
              id="setup-error"
              role="alert"
              className="text-center text-sm text-danger"
            >
              {error}
            </p>
          )}
        </form>
      ) : (
        <>
          <PinPad
            disabled={pending}
            value={pin}
            onChange={setPin}
            onComplete={submit}
            error={!!error}
          />
          <button
            type="button"
            disabled={pending}
            className="mt-5 text-sm text-secondary"
            onClick={() => {
              setStep('info')
              setPin('')
              setError('')
            }}
          >
            {t('setup.prev')}
          </button>
          <div role="status" className="mt-2 h-5 text-sm text-danger">
            {pending ? (
              <span className="text-secondary">{t('setup.creating')}</span>
            ) : (
              error
            )}
          </div>
        </>
      )}
      <LanguageSwitch className="mt-8 w-[180px]" />
    </div>
  )
}
