'use client'

import { useState } from 'react'
import { ChevronDown, ImageIcon, MessageSquareText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useT } from '@/components/i18n-provider'
import {
  discoverLlmModels,
  updateLlmSettings,
  testLlmConnection,
} from '@/lib/actions/admin'
import {
  IMAGE_DEFAULTS,
  LLM_DEFAULTS,
  PROVIDERS,
  type LlmProvider,
  type ModelKind,
  type PublicLlmConfig,
} from '@/lib/llm/config'
import { chooseDiscoveredModel } from '@/lib/llm/model-list'

const selectClass =
  'mf-inset h-11 w-full min-w-0 appearance-auto px-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-accent'
const names = {
  deepseek: 'DeepSeek',
  gemini: 'Google Gemini',
  openai: 'OpenAI',
}

function draft(config: PublicLlmConfig) {
  return { ...config, apiKey: '' }
}

function ModelPanel({
  kind,
  config,
}: {
  kind: ModelKind
  config: PublicLlmConfig
}) {
  const t = useT()
  const image = kind === 'image'
  const title = t(image ? 'admin.imageModel' : 'admin.llmModel')
  const Icon = image ? ImageIcon : MessageSquareText
  const [saved, setSaved] = useState(config)
  const [form, setForm] = useState(() => draft(config))
  const [options, setOptions] = useState<string[]>([])
  const [custom, setCustom] = useState(true)
  const [busy, setBusy] = useState<'discover' | 'test' | 'save'>()
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const id = 'ai-' + kind
  const dirty =
    form.apiKey !== '' ||
    (Object.keys(saved) as (keyof PublicLlmConfig)[]).some(
      (key) => saved[key] !== form[key],
    )
  const compatible = form.provider === 'compatible'
  const hasKey = saved.apiKeyConfigured && saved.baseUrl === form.baseUrl
  const providerName = (provider: LlmProvider) =>
    provider === 'compatible' ? t('admin.compatible') : names[provider]

  function update(patch: Partial<typeof form>) {
    setMessage('')
    setForm((prev) => ({ ...prev, ...patch }))
  }

  function changeProvider(provider: LlmProvider) {
    const defaults = LLM_DEFAULTS[provider]
    setOptions([])
    setCustom(true)
    update(
      provider === saved.provider
        ? draft(saved)
        : {
            provider,
            baseUrl: defaults.baseUrl,
            model: image ? IMAGE_DEFAULTS[provider] : defaults.model,
            apiKey: '',
            allowPrivateNetwork: false,
            visionEnabled: false,
          },
    )
  }

  async function run(action: 'save' | 'test' | 'discover') {
    if (busy) return
    setBusy(action)
    setMessage('')
    setFailed(false)
    const input = { ...form, kind }
    try {
      const result:
        | { ok: false; error: string }
        | { ok: true; config?: PublicLlmConfig; models?: string[] } =
        action === 'save'
          ? await updateLlmSettings(input)
          : action === 'test'
            ? await testLlmConnection(input)
            : await discoverLlmModels(input)
      if (!result.ok) {
        setFailed(true)
        setMessage(result.error)
      } else if (result.config) {
        setSaved(result.config)
        setForm(draft(result.config))
        setMessage(t('common.saved'))
      } else if (result.models) {
        const models = result.models
        setOptions(models)
        setCustom(false)
        update({
          model: chooseDiscoveredModel(models, form.model, form.provider),
        })
        setMessage(t('admin.llmModelsFound', { n: models.length }))
      } else {
        setMessage(t(image ? 'admin.imageChecked' : 'admin.testOk'))
      }
    } catch {
      setFailed(true)
      setMessage(t(action === 'save' ? 'err.saveFailed' : 'admin.testFailed'))
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="mf-raised group min-w-0 p-4"
    >
      <summary className="flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
        <span className="mf-tonal flex size-10 shrink-0 items-center justify-center rounded-2xl text-accent">
          <Icon aria-hidden="true" size={20} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-ink">{title}</span>
            <span
              className={
                saved.enabled
                  ? 'rounded-full bg-accent/10 px-2 py-0.5 text-xs text-accent'
                  : 'rounded-full bg-trough px-2 py-0.5 text-xs text-secondary'
              }
            >
              {t(
                dirty
                  ? 'admin.aiUnsaved'
                  : saved.enabled
                    ? 'admin.on'
                    : 'admin.off',
              )}
            </span>
          </span>
          <span className="mt-1 block truncate text-xs text-secondary">
            {providerName(form.provider)} ·{' '}
            {form.model || t('admin.llmKeyMissing')}
          </span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className="size-4 shrink-0 text-secondary transition-transform group-open:rotate-180"
        />
      </summary>
      <form
        aria-label={title}
        onSubmit={(event) => {
          event.preventDefault()
          void run('save')
        }}
      >
        <fieldset
          disabled={!!busy}
          className="mt-4 min-w-0 space-y-4 border-t border-current/10 pt-4"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="font-medium text-ink">
                {t(image ? 'admin.enableImage' : 'admin.enableText')}
              </p>
              <p className="mt-1 text-xs leading-5 text-secondary">
                {t(image ? 'admin.imageHint' : 'admin.textHint')}
              </p>
            </div>
            <Switch
              label={t(image ? 'admin.enableImage' : 'admin.enableText')}
              checked={form.enabled}
              onChange={(enabled) => update({ enabled })}
            />
          </div>
          <div>
            <Label htmlFor={id + '-provider'}>{t('admin.llmProvider')}</Label>
            <select
              id={id + '-provider'}
              className={selectClass}
              value={form.provider}
              onChange={(event) =>
                changeProvider(event.target.value as LlmProvider)
              }
            >
              {PROVIDERS.filter((p) => !image || p !== 'deepseek').map((p) => (
                <option key={p} value={p}>
                  {providerName(p)}
                </option>
              ))}
            </select>
          </div>
          {compatible && (
            <div>
              <Label htmlFor={id + '-url'}>{t('admin.llmBaseUrl')}</Label>
              <Input
                id={id + '-url'}
                type="url"
                value={form.baseUrl}
                maxLength={500}
                autoCapitalize="none"
                spellCheck={false}
                placeholder="https://example.com/v1"
                onChange={(e) => {
                  setOptions([])
                  setCustom(true)
                  update({ baseUrl: e.target.value, apiKey: '' })
                }}
              />
              <p className="mt-1.5 text-xs text-secondary">
                {t(image ? 'admin.imageProtocol' : 'admin.textProtocol')}
              </p>
            </div>
          )}
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-3">
              <Label className="mb-0" htmlFor={id + '-key'}>
                {t('admin.llmApiKey')}
              </Label>
              <span className="text-xs text-secondary">
                {t(hasKey ? 'admin.llmKeyConfigured' : 'admin.llmKeyMissing')}
              </span>
            </div>
            <Input
              id={id + '-key'}
              type="password"
              autoComplete="new-password"
              maxLength={500}
              value={form.apiKey}
              onChange={(e) => update({ apiKey: e.target.value })}
              placeholder={hasKey ? t('admin.keepKey') : t('admin.enterKey')}
            />
          </div>
          <div>
            <div className="mb-2 flex items-center justify-between gap-3">
              <Label className="mb-0" htmlFor={id + '-model'}>
                {t('admin.modelName')}
              </Label>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                loading={busy === 'discover'}
                onClick={() => void run('discover')}
              >
                {t('admin.llmFetchModels')}
              </Button>
            </div>
            {custom ? (
              <Input
                id={id + '-model'}
                maxLength={200}
                autoCapitalize="none"
                spellCheck={false}
                value={form.model}
                placeholder={t('admin.llmEnterCustom')}
                onChange={(e) => update({ model: e.target.value })}
              />
            ) : (
              <select
                id={id + '-model'}
                className={selectClass}
                value={form.model}
                onChange={(e) => update({ model: e.target.value })}
              >
                {options.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            )}
            {options.length > 0 && (
              <button
                type="button"
                className="mt-2 text-xs font-semibold text-accent"
                onClick={() => {
                  if (custom)
                    update({
                      model: chooseDiscoveredModel(
                        options,
                        form.model,
                        form.provider,
                      ),
                    })
                  setCustom(!custom)
                }}
              >
                {t(
                  custom ? 'admin.llmChooseDiscovered' : 'admin.llmEnterCustom',
                )}
              </button>
            )}
          </div>
          {(compatible || form.allowPrivateNetwork) && (
            <div>
              <div className="flex items-center justify-between gap-3 text-sm">
                {t('admin.llmAllowPrivateNetwork')}
                <Switch
                  label={t('admin.llmAllowPrivateNetwork')}
                  checked={form.allowPrivateNetwork}
                  onChange={(allowPrivateNetwork) =>
                    update({ allowPrivateNetwork })
                  }
                />
              </div>
              <p className="mt-2 text-xs leading-5 text-secondary">
                {t(
                  form.allowPrivateNetwork
                    ? 'admin.llmAllowPrivateNetworkWarning'
                    : 'admin.llmAllowPrivateNetworkDesc',
                )}
              </p>
            </div>
          )}
          {!image && (
            <div className="space-y-3">
              {(
                [
                  'generateEnabled',
                  'recommendEnabled',
                  'visionEnabled',
                ] as const
              ).map((key) => (
                <div
                  key={key}
                  className="flex items-center justify-between gap-2 text-sm"
                >
                  {t('admin.' + key)}
                  <Switch
                    label={t('admin.' + key)}
                    disabled={!form.enabled}
                    checked={form.enabled && !!form[key]}
                    onChange={(v) => update({ [key]: v })}
                  />
                </div>
              ))}
              <p className="text-xs leading-5 text-secondary">
                {t('admin.visionHint')}
              </p>
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              variant="secondary"
              className="flex-1"
              loading={busy === 'test'}
              onClick={() => void run('test')}
            >
              {t(image ? 'admin.checkImage' : 'admin.test')}
            </Button>
            <Button type="submit" className="flex-1" loading={busy === 'save'}>
              {t('admin.saveSettings')}
            </Button>
          </div>
        </fieldset>
        {message && (
          <p
            role={failed ? 'alert' : 'status'}
            className={
              'mt-3 text-sm ' + (failed ? 'text-danger' : 'text-accent')
            }
          >
            {message}
          </p>
        )}
      </form>
    </details>
  )
}

export function LlmSettings({
  config,
}: {
  config: Record<ModelKind, PublicLlmConfig>
}) {
  return (
    <div className="space-y-3">
      <ModelPanel kind="text" config={config.text} />
      <ModelPanel kind="image" config={config.image} />
    </div>
  )
}
