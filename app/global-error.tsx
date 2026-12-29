'use client'

// 根布局出错时，语言上下文和全局样式可能都不可用。
export default function GlobalError({
  reset,
  retry = reset,
}: {
  reset: () => void
  retry?: () => void
}) {
  return (
    <html lang="zh-CN">
      <body
        style={{
          margin: 0,
          background: '#f7f8f4',
          color: '#18362a',
          fontFamily: 'system-ui, sans-serif',
        }}
      >
        <main
          style={{ display: 'grid', minHeight: '100dvh', placeItems: 'center' }}
        >
          <div style={{ padding: 24, textAlign: 'center' }}>
            <h1 style={{ margin: 0, fontSize: 24 }}>饭搭子暂时无法加载</h1>
            <p lang="en" style={{ color: '#5d6b60' }}>
              GoEat couldn’t load.
            </p>
            <button
              type="button"
              onClick={retry}
              style={{
                border: 0,
                borderRadius: 16,
                padding: '12px 22px',
                background: '#198253',
                color: '#fff',
                font: 'inherit',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              重试 / <span lang="en">Try again</span>
            </button>
          </div>
        </main>
      </body>
    </html>
  )
}
