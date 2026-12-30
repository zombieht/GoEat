'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Copy, KeyRound, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { List, Row } from '@/components/ui/list'
import { IconChip } from '@/components/ui/icon-chip'
import { Segmented } from '@/components/ui/segmented'
import { useToast } from '@/components/ui/toast'
import { useLocale, useT } from '@/components/i18n-provider'
import { createApiToken, deleteApiToken } from '@/lib/actions/api-tokens'
import type { ApiTokenScope } from '@/lib/api/tokens'

type TokenRow = {
  id: string
  name: string
  prefix: string
  scope: ApiTokenScope
  expired: boolean
  expiresAt: string | null
  /** 已按家庭时区格式化 */
  lastUsed: string | null
}

const EXPIRY_OPTIONS: Array<number | null> = [null, 7, 30, 90, 365]

function CopyButton({ text }: { text: string }) {
  const t = useT()
  const toast = useToast()
  const locale = useLocale()
  const [done, setDone] = useState(false)
  return (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
        } catch {
          // 局域网 HTTP 页面可能没有 Clipboard API。
          const field = document.createElement('textarea')
          const previous = document.activeElement
          try {
            field.value = text
            field.readOnly = true
            field.className = 'fixed left-0 top-0 opacity-0'
            document.body.appendChild(field)
            field.select()
            if (!document.execCommand('copy')) throw new Error()
          } catch {
            setDone(false)
            toast.error(
              locale === 'zh'
                ? '复制失败，请手动复制'
                : 'Copy failed. Please copy manually.',
            )
            return
          } finally {
            field.remove()
            if (previous instanceof HTMLElement)
              previous.focus({ preventScroll: true })
          }
        }
        setDone(true)
        toast.success(t('api.copied'))
        setTimeout(() => setDone(false), 1500)
      }}
    >
      {done ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
      {done ? t('api.copied') : t('api.copy')}
    </Button>
  )
}

export function ApiTokens({
  tokens,
  origin,
}: {
  tokens: TokenRow[]
  origin: string
}) {
  const router = useRouter()
  const t = useT()
  const toast = useToast()
  const [name, setName] = useState('')
  const [scope, setScope] = useState<ApiTokenScope>('write')
  const [expiresInDays, setExpiresInDays] = useState<number | null>(null)
  const [fresh, setFresh] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [creating, startCreating] = useTransition()
  const [target, setTarget] = useState<TokenRow | null>(null)
  const [deleting, startDeleting] = useTransition()

  const create = () =>
    startCreating(async () => {
      setError('')
      try {
        const res = await createApiToken(name || t('api.defaultName'), {
          scope,
          expiresInDays,
        })
        if (res.ok) {
          setFresh(res.token)
          setName('')
          router.refresh()
        } else {
          setError(res.error)
        }
      } catch {
        setError(t('home.failed'))
      }
    })

  const revoke = () => {
    if (!target || deleting) return
    startDeleting(async () => {
      try {
        const res = await deleteApiToken(target.id)
        if (!res.ok) return void toast.error(res.error)
        if (fresh?.startsWith(target.prefix)) setFresh(null)
        toast.success(t('api.revoked'))
        router.refresh()
      } catch {
        toast.error(t('home.failed'))
      } finally {
        setTarget(null)
      }
    })
  }
  const example = `curl -H "Authorization: Bearer ${fresh ?? 'ge_…'}" ${origin}/api/v1/dishes`

  return (
    <div className="space-y-5">
      <form
        className="mf-raised space-y-3 p-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (!creating && !deleting) create()
        }}
      >
        <div className="flex gap-2">
          <Input
            className="min-w-0 flex-1"
            value={name}
            maxLength={30}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('api.namePh')}
            aria-label={t('api.name')}
          />
          <Button loading={creating} disabled={deleting} type="submit">
            {t('api.create')}
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label>{t('api.scope')}</Label>
            <Segmented<ApiTokenScope>
              value={scope}
              onChange={setScope}
              layoutId="api-token-scope"
              options={[
                { value: 'write', label: t('api.scopeWrite') },
                { value: 'read', label: t('api.scopeRead') },
              ]}
            />
          </div>
          <div>
            <Label htmlFor="api-expiry">{t('api.expiry')}</Label>
            <select
              id="api-expiry"
              value={expiresInDays === null ? '' : String(expiresInDays)}
              onChange={(e) =>
                setExpiresInDays(e.target.value ? Number(e.target.value) : null)
              }
              className="mf-inset h-11 w-full appearance-auto px-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-accent"
            >
              {EXPIRY_OPTIONS.map((days) => (
                <option
                  key={days === null ? 'never' : days}
                  value={days === null ? '' : String(days)}
                >
                  {days === null
                    ? t('api.expiryNever')
                    : t('api.expiryDays', { n: days })}
                </option>
              ))}
            </select>
          </div>
        </div>

        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        {fresh && (
          <div className="space-y-2 rounded-2xl bg-tint p-3">
            <p className="text-sm font-semibold text-accent">
              {t('api.freshTitle')}
            </p>
            <code className="block break-all rounded-xl bg-surface px-3 py-2 text-[13px] text-ink">
              {fresh}
            </code>
            <CopyButton text={fresh} />
          </div>
        )}
      </form>
      {target && (
        <ConfirmDialog
          open
          onOpenChange={() => setTarget(null)}
          title={t('api.revoke')}
          description={t('api.revokeConfirm', { name: target.name })}
          confirmLabel={t('api.revoke')}
          loading={deleting}
          onConfirm={revoke}
        />
      )}
      {tokens.length > 0 && (
        <List>
          {tokens.map((tk) => (
            <Row
              key={tk.id}
              chevron={false}
              leading={
                <IconChip tone={tk.expired ? 'danger' : 'neutral'}>
                  <KeyRound />
                </IconChip>
              }
              title={
                <span className="flex flex-wrap items-center gap-1.5">
                  <span>{tk.name}</span>
                  <Badge tone={tk.scope === 'read' ? 'neutral' : 'accent'}>
                    {t(
                      tk.scope === 'read' ? 'api.scopeRead' : 'api.scopeWrite',
                    )}
                  </Badge>
                  {tk.expired && (
                    <Badge tone="danger">{t('api.expired')}</Badge>
                  )}
                </span>
              }
              subtitle={[
                `${tk.prefix}…`,
                tk.expiresAt && !tk.expired
                  ? t('api.expiresAt', { time: tk.expiresAt })
                  : null,
                tk.lastUsed
                  ? t('api.lastUsed', { time: tk.lastUsed })
                  : t('api.neverUsed'),
              ]
                .filter(Boolean)
                .join(' · ')}
              trailing={
                <button
                  type="button"
                  aria-label={t('api.revoke')}
                  disabled={creating || deleting}
                  onClick={() => setTarget(tk)}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-danger active:bg-danger/10"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              }
            />
          ))}
        </List>
      )}

      <div className="mf-inset space-y-2 rounded-2xl p-4 text-sm">
        <p className="font-semibold text-ink">{t('api.quickStart')}</p>
        <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-xl bg-surface px-3 py-2 text-[12px] leading-5 text-ink">
          {example}
        </pre>
        <p className="text-secondary">{t('api.endpoints')}</p>
        <ul className="space-y-0.5 font-mono text-[12px] text-secondary">
          <li>GET/POST /api/v1/dishes</li>
          <li>GET/PATCH/DELETE /api/v1/dishes/:id</li>
          <li>GET/POST /api/v1/meals</li>
          <li>GET/PATCH /api/v1/meals/:id</li>
          <li>POST /api/v1/meals/:id/orders</li>
          <li>POST /api/v1/meals/:id/recommend</li>
          <li>GET/PATCH /api/v1/meals/:id/shopping</li>
          <li>GET/POST /api/v1/pantry · PATCH/DELETE /api/v1/pantry/:id</li>
          <li>GET /api/v1/me</li>
        </ul>
        <a
          href="https://github.com/zombieht/GoEat/blob/main/doc/API.md"
          target="_blank"
          rel="noreferrer"
          className="inline-block font-medium text-accent"
        >
          {t('api.docs')} →
        </a>
      </div>
    </div>
  )
}
