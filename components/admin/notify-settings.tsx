'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Bell, BellOff, Plus, Send, Trash2 } from 'lucide-react'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Segmented } from '@/components/ui/segmented'
import { Switch } from '@/components/ui/switch'
import { List, Row } from '@/components/ui/list'
import { IconChip } from '@/components/ui/icon-chip'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { useT } from '@/components/i18n-provider'
import {
  deleteNotifyChannel,
  saveNotifyChannel,
  testNotifyChannel,
  updateNotifyConfig,
} from '@/lib/actions/notify'
import type { PublicNotifyChannel } from '@/lib/notify/credentials'
import {
  NOTIFY_CHANNEL_TYPES,
  NOTIFY_EVENTS,
  type NotifyChannelType,
  type NotifyEvent,
} from '@/lib/notify/events'

const URL_PH: Record<NotifyChannelType, string> = {
  wecom: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…',
  feishu: 'https://open.feishu.cn/open-apis/bot/v2/hook/…',
  dingtalk: 'https://oapi.dingtalk.com/robot/send?access_token=…',
  bark: 'https://api.day.app/<key>',
  webhook: 'https://example.com/goeat-hook',
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex-none rounded-full px-3 py-1.5 text-sm ${
        active ? 'bg-tint font-medium text-accent' : 'bg-trough text-secondary'
      }`}
    >
      {children}
    </button>
  )
}

function ChannelDialog({
  channel,
  onClose,
}: {
  channel: PublicNotifyChannel | null
  onClose: () => void
}) {
  const router = useRouter()
  const t = useT()
  const [type, setType] = useState<NotifyChannelType>(channel?.type ?? 'wecom')
  const [name, setName] = useState(channel?.name ?? '')
  // 已保存渠道的地址经加密且脱敏，留空表示保留原地址。
  const [url, setUrl] = useState('')
  const [allowPrivateNetwork, setAllowPrivateNetwork] = useState(
    channel?.allowPrivateNetwork ?? false,
  )
  const [enabled, setEnabled] = useState(channel?.enabled ?? true)
  const [events, setEvents] = useState<NotifyEvent[]>(
    channel?.events ?? [...NOTIFY_EVENTS],
  )
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [saving, startSaving] = useTransition()
  const [testing, startTesting] = useTransition()
  const [deleting, startDeleting] = useTransition()

  const [confirming, setConfirming] = useState(false)
  const busy = saving || testing || deleting
  const canSubmit = Boolean(url.trim()) || Boolean(channel?.urlConfigured)

  const toggleEvent = (e: NotifyEvent) =>
    setEvents((cur) =>
      cur.includes(e) ? cur.filter((x) => x !== e) : [...cur, e],
    )

  const save = () =>
    startSaving(async () => {
      setMsg(null)
      try {
        const res = await saveNotifyChannel(channel?.id ?? null, {
          name: name.trim() || t(`notify.type.${type}`),
          type,
          url,
          allowPrivateNetwork,
          enabled,
          events,
        })
        if (res.ok) {
          onClose()
          router.refresh()
        } else {
          setMsg({ ok: false, text: res.error })
        }
      } catch {
        setMsg({ ok: false, text: t('home.failed') })
      }
    })

  const test = () =>
    startTesting(async () => {
      setMsg(null)
      try {
        const res = await testNotifyChannel({
          id: channel?.id ?? null,
          type,
          url,
          allowPrivateNetwork,
        })
        setMsg(
          res.ok
            ? { ok: true, text: t('notify.testSent') }
            : { ok: false, text: res.error },
        )
        if (channel?.id && !url.trim()) router.refresh()
      } catch {
        setMsg({ ok: false, text: t('home.failed') })
      }
    })

  const remove = () =>
    startDeleting(async () => {
      if (!channel) return
      try {
        const res = await deleteNotifyChannel(channel.id)
        if (res.ok) {
          onClose()
          router.refresh()
        } else {
          setMsg({ ok: false, text: res.error })
        }
      } catch {
        setMsg({ ok: false, text: t('home.failed') })
      } finally {
        setConfirming(false)
      }
    })

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        title={channel ? t('notify.editChannel') : t('notify.addChannel')}
        className="max-h-[90dvh] overflow-y-auto"
      >
        <div className="space-y-4">
          <div>
            <Label>{t('notify.type')}</Label>
            <div className="mf-rail -mx-5 px-5">
              {NOTIFY_CHANNEL_TYPES.map((x) => (
                <Chip key={x} active={type === x} onClick={() => setType(x)}>
                  {t(`notify.type.${x}`)}
                </Chip>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-secondary">
              {t(`notify.hint.${type}`)}
            </p>
          </div>

          <div>
            <Label htmlFor="notify-url">{t('notify.url')}</Label>
            <Input
              id="notify-url"
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={
                channel?.urlConfigured ? t('notify.urlKeepPh') : URL_PH[type]
              }
              autoCapitalize="none"
              spellCheck={false}
            />
            {channel?.urlUnavailable ? (
              <p className="mt-1.5 text-xs text-danger">
                {t('notify.urlUnavailable')}
              </p>
            ) : (
              channel?.urlMask && (
                <p className="mt-1.5 truncate text-xs text-secondary">
                  {t('notify.urlSaved', { host: channel.urlMask })}
                </p>
              )
            )}
          </div>

          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[15px] text-ink">{t('notify.allowPrivate')}</p>
              <p className="mt-0.5 text-xs text-secondary">
                {t('notify.allowPrivateDesc')}
              </p>
            </div>
            <Switch
              label={t('notify.allowPrivate')}
              checked={allowPrivateNetwork}
              onChange={setAllowPrivateNetwork}
            />
          </div>

          <div>
            <Label htmlFor="notify-name">{t('notify.name')}</Label>
            <Input
              id="notify-name"
              value={name}
              maxLength={20}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('notify.namePh')}
            />
          </div>

          <div>
            <Label>{t('notify.events')}</Label>
            <div className="flex flex-wrap gap-2">
              {NOTIFY_EVENTS.map((e) => (
                <Chip
                  key={e}
                  active={events.includes(e)}
                  onClick={() => toggleEvent(e)}
                >
                  {t(`notify.event.${e}`)}
                </Chip>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between">
            <p className="text-[15px] text-ink">{t('notify.enabled')}</p>
            <Switch
              label={t('notify.enabled')}
              checked={enabled}
              onChange={setEnabled}
            />
          </div>

          {channel?.lastError && (
            <p className="rounded-xl bg-danger/10 px-3 py-2 text-xs text-danger">
              {t('notify.lastError', { reason: channel.lastError })}
            </p>
          )}

          {msg && (
            <p
              role={msg.ok ? 'status' : 'alert'}
              className={`text-sm ${msg.ok ? 'text-accent' : 'text-danger'}`}
            >
              {msg.text}
            </p>
          )}

          <div className="flex gap-2">
            {channel && (
              <Button
                variant="secondary"
                size="icon"
                aria-label={t('common.delete')}
                loading={deleting}
                disabled={busy}
                onClick={() => setConfirming(true)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
            <Button
              variant="secondary"
              loading={testing}
              disabled={busy || !canSubmit}
              onClick={test}
            >
              <Send className="h-4 w-4" />
              {t('notify.test')}
            </Button>
            <Button
              className="flex-1"
              loading={saving}
              disabled={busy || !canSubmit}
              onClick={save}
            >
              {t('common.save')}
            </Button>
          </div>
        </div>
      </DialogContent>
      {channel && (
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={t('common.delete')}
          description={t('common.delete') + ' · ' + channel.name}
          confirmLabel={t('common.delete')}
          loading={deleting}
          onConfirm={remove}
        />
      )}
    </Dialog>
  )
}

export function NotifySettings({
  channels,
  config,
}: {
  channels: PublicNotifyChannel[]
  config: { baseUrl: string; deadlineMinutes: number; locale: 'zh' | 'en' }
}) {
  const t = useT()
  const [editing, setEditing] = useState<PublicNotifyChannel | 'new' | null>(
    null,
  )
  const [baseUrl, setBaseUrl] = useState(config.baseUrl)
  const [minutes, setMinutes] = useState(String(config.deadlineMinutes))
  const [locale, setLocale] = useState(config.locale)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [saving, startSaving] = useTransition()

  const saveConfig = () =>
    startSaving(async () => {
      setMsg(null)
      try {
        const res = await updateNotifyConfig({
          baseUrl,
          deadlineMinutes: Math.round(Number(minutes) || 30),
          locale,
        })
        setMsg({ ok: res.ok, text: res.ok ? t('common.saved') : res.error })
      } catch {
        setMsg({ ok: false, text: t('home.failed') })
      }
    })

  return (
    <div className="space-y-3">
      {channels.length > 0 && (
        <List>
          {channels.map((c) => {
            const statusText = c.urlUnavailable
              ? t('notify.statusKeyMissing')
              : c.lastError
                ? t('notify.statusFailed', { reason: c.lastError })
                : c.lastSentAt
                  ? t('notify.statusOk')
                  : null
            return (
              <Row
                key={c.id}
                onClick={() => setEditing(c)}
                leading={
                  <IconChip
                    tone={
                      c.urlUnavailable || c.lastError
                        ? 'danger'
                        : c.enabled
                          ? 'accent'
                          : 'neutral'
                    }
                  >
                    {c.enabled ? <Bell /> : <BellOff />}
                  </IconChip>
                }
                title={c.name}
                subtitle={[
                  t(`notify.type.${c.type}`),
                  c.events
                    .map((e) => t(`notify.event.${e}`))
                    .join(t('common.listSep')) || t('notify.noEvents'),
                  statusText,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              />
            )
          })}
        </List>
      )}
      <Button variant="tonal" size="sm" onClick={() => setEditing('new')}>
        <Plus className="h-4 w-4" />
        {t('notify.addChannel')}
      </Button>

      <div className="mf-raised space-y-4 p-4">
        <div>
          <Label htmlFor="notify-base">{t('notify.baseUrl')}</Label>
          <Input
            id="notify-base"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://goeat.example.com"
            autoCapitalize="none"
            spellCheck={false}
          />
          <p className="mt-1.5 text-xs text-secondary">
            {t('notify.baseUrlDesc')}
          </p>
        </div>
        <div>
          <Label htmlFor="notify-minutes">{t('notify.deadlineMinutes')}</Label>
          <Input
            id="notify-minutes"
            inputMode="numeric"
            className="w-28"
            value={minutes}
            onChange={(e) => setMinutes(e.target.value.replace(/\D/g, ''))}
          />
        </div>
        <div>
          <Label>{t('notify.locale')}</Label>
          <Segmented
            value={locale}
            onChange={setLocale}
            layoutId="notify-locale"
            options={[
              { value: 'zh', label: '中文' },
              { value: 'en', label: 'English' },
            ]}
          />
        </div>
        <div className="flex items-center gap-3">
          <Button loading={saving} onClick={saveConfig}>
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

      {editing && (
        <ChannelDialog
          key={editing === 'new' ? 'new' : editing.id}
          channel={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}
