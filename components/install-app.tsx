'use client'

import { useEffect, useState, createContext, useContext } from 'react'
import { Download } from 'lucide-react'
import { useLocale } from './i18n-provider'

type Prompt = Event & { prompt: () => Promise<void> }
const InstallContext = createContext<{
  prompt: Prompt | null
  installed: boolean
  secure: boolean
} | null>(null)

export function AppInstallProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const [state, setState] =
    useState<React.ContextType<typeof InstallContext>>(null)
  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)')
    function update(e?: Event) {
      setState({
        prompt: e?.type === 'beforeinstallprompt' ? (e as Prompt) : null,
        installed: e?.type === 'appinstalled' || standalone.matches,
        secure: window.isSecureContext,
      })
    }
    update()
    if (
      process.env.NODE_ENV === 'production' &&
      window.isSecureContext &&
      'serviceWorker' in navigator
    ) {
      navigator.serviceWorker.register('/sw.js').catch(() => {})
    }
    window.addEventListener('beforeinstallprompt', update)
    window.addEventListener('appinstalled', update)
    standalone.addEventListener('change', update)
    return () => {
      window.removeEventListener('beforeinstallprompt', update)
      window.removeEventListener('appinstalled', update)
      standalone.removeEventListener('change', update)
    }
  }, [])
  return (
    <InstallContext.Provider value={state}>{children}</InstallContext.Provider>
  )
}

export function InstallApp() {
  const state = useContext(InstallContext)
  const zh = useLocale() === 'zh'
  const [used, setUsed] = useState<Prompt | null>(null)
  if (!state || state.installed) return null
  const prompt = state.prompt
  const title = zh ? '添加到主屏幕' : 'Add to Home Screen'
  return (
    <div className="mf-raised mt-5 p-4 text-sm">
      <div className="flex items-center gap-2 font-semibold text-accent">
        <Download size={18} />
        {title}
      </div>
      {prompt && used !== prompt ? (
        <button
          className="mf-outline mt-3 px-4 py-2"
          onClick={async () => {
            setUsed(prompt)
            try {
              await prompt.prompt()
            } catch {
              /* Show manual steps after dismissal. */
            }
          }}
        >
          {zh ? '安装饭搭子' : 'Install GoEat'}
        </button>
      ) : (
        <p className="mt-2 text-secondary">
          {!state.secure
            ? zh
              ? '使用 HTTPS 打开家庭厨房后，即可启用安装和离线图解。'
              : 'Open GoEat over HTTPS to enable installation and offline recipes.'
            : zh
              ? '在 Safari 点「分享 → 添加到主屏幕」，或在浏览器菜单选择「安装应用」。'
              : 'In Safari, choose Share → Add to Home Screen, or select Install app in your browser menu.'}
        </p>
      )}
    </div>
  )
}
