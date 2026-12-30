type Browser = {
  history: Pick<History, 'state' | 'pushState' | 'replaceState' | 'go'>
  location: Pick<Location, 'href'>
  addEventListener(type: 'popstate', listener: () => void): void
  requestAnimationFrame(callback: () => void): void
}

type Entry = {
  id: number
  url: string
  onDismiss: () => void
  mounted: boolean
  navigating: () => boolean
}

/** 每个窗口共用一份栈。保留 Next 写入的路由树和内部标记。 */
export function createOverlayHistory(browser: Browser) {
  const { history, location } = browser
  const stack: Entry[] = []
  let nextId = 0
  let listening = false
  let pendingRewind = 0
  let rewinding: { url: string; target?: number } | undefined
  let restore: (() => void) | undefined
  const waiting: Entry[] = []

  function token() {
    return history.state?.__goeatOverlay
  }

  function write(entry: Entry, replace = false) {
    const state = { ...history.state, __goeatOverlay: entry.id }
    if (replace) history.replaceState(state, '', entry.url)
    else history.pushState(state, '', entry.url)
    stack.push(entry)
  }

  function ownsCurrent() {
    const top = stack.at(-1)
    return (
      top &&
      !top.navigating() &&
      top.url === location.href &&
      top.id === token()
    )
  }

  function rewind() {
    // 父层可能先卸载，等其上所有子层关闭后才能一起回退。
    if (!ownsCurrent()) return
    const count =
      stack.length - 1 - stack.findLastIndex((entry) => entry.mounted)
    if (pendingRewind) {
      pendingRewind = count
      return
    }
    if (!count) return
    pendingRewind = count
    queueMicrotask(() => {
      if (!pendingRewind) return
      const count = pendingRewind
      pendingRewind = 0
      if (!ownsCurrent()) {
        stack.splice(-count)
        waiting.length = 0
        return
      }
      const steps = waiting.some((entry) => entry.mounted) ? count - 1 : count
      stack.splice(-steps)
      rewinding = { url: location.href, target: stack.at(-1)?.id }
      history.go(-steps)
    })
  }

  function push(entry: Entry) {
    if (!entry.mounted || entry.url !== location.href) return
    if (rewinding) {
      // go 异步执行，等浏览器落到目标记录后再写入新层。
      waiting.push(entry)
      return
    }
    restore?.()
    if (stack.length && !ownsCurrent()) {
      stack.length = 0
      pendingRewind = 0
      waiting.length = 0
    }
    if (pendingRewind) {
      // 多层关闭时先回到最底下的待回收记录，再用新层替换它。
      if (pendingRewind > 1) {
        waiting.push(entry)
        return
      }
      pendingRewind--
      stack.pop()
      write(entry, true)
      return
    }
    write(entry)
  }

  function onPop() {
    if (rewinding) {
      const { url, target } = rewinding
      rewinding = undefined
      if (url !== location.href || target !== token()) {
        waiting.length = 0
      } else {
        for (const entry of waiting.splice(0)) {
          if (
            ownsCurrent() &&
            !stack.at(-1)?.mounted &&
            entry.mounted &&
            entry.url === location.href
          ) {
            stack.pop()
            write(entry, true)
          } else {
            push(entry)
          }
        }
        rewind()
        return
      }
    }
    const url = location.href
    const target = token()
    const removed: Entry[] = []
    while (stack.length && stack.at(-1)?.id !== target) {
      removed.push(stack.pop()!)
    }
    if (!removed.length) return

    // 先给 React 一帧提交关闭。若关闭请求打开了确认框，在注册子层前
    // 提前恢复仍挂载的父层，保证取消确认后下一次返回仍能触发草稿保护。
    const recover = () => {
      if (restore !== recover) return
      restore = undefined
      if (url !== location.href || target !== token()) return
      for (const entry of removed.toReversed()) {
        if (entry.mounted && !entry.navigating() && entry.url === url)
          write(entry)
      }
    }
    restore = recover
    browser.requestAnimationFrame(recover)
    for (const entry of removed) {
      if (entry.mounted) entry.onDismiss()
    }
    rewind()
  }

  return function pushOverlay(onDismiss: () => void, navigating = () => false) {
    if (!listening) {
      browser.addEventListener('popstate', onPop)
      listening = true
    }
    const entry = {
      id: ++nextId,
      url: location.href,
      onDismiss,
      navigating,
      mounted: true,
    }
    push(entry)
    return () => {
      entry.mounted = false
      const index = stack.indexOf(entry)
      if (index < 0) return
      if (rewinding && rewinding.url === entry.url) return
      if (!ownsCurrent() || entry.url !== location.href) {
        stack.splice(index, 1)
        return
      }
      rewind()
    }
  }
}

let register: ReturnType<typeof createOverlayHistory> | undefined
let clientNavigation = 0

export function markClientNavigation() {
  clientNavigation++
}

export function navigationVersion() {
  return clientNavigation
}

export function pushOverlay(onDismiss: () => void, navigating: () => boolean) {
  register ??= createOverlayHistory(window)
  return register(onDismiss, navigating)
}
