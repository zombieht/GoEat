import { watch, type FSWatcher } from 'node:fs'
import type { Clock } from './sync'

type Listener = (clock: Clock | null) => void

// File events only wake the reader. Read committed revisions so rollbacks,
// checkpoints and repeated writes never create spurious client updates.
export function createChangeFeed(
  path: string,
  read: () => Clock,
  interval = 4000,
) {
  const listeners = new Set<Listener>()
  const watchers = new Map<string, FSWatcher>()
  let fallback: ReturnType<typeof setInterval> | undefined
  let wake: ReturnType<typeof setTimeout> | undefined
  function deliver() {
    if (!listeners.size) return
    let clock: Clock | null = null
    try {
      clock = read()
    } catch {
      /* SSE clients reconnect on a failed read. */
    }
    for (const listener of listeners) listener(clock)
  }
  function schedule() {
    if (wake || !listeners.size) return
    wake = setTimeout(() => {
      wake = undefined
      deliver()
    }, 40)
  }
  function monitor(file: string) {
    if (watchers.has(file)) return
    try {
      const watcher = watch(file, { persistent: false }, (event) => {
        if (event === 'rename') detach()
        schedule()
      })
      function detach() {
        watcher.close()
        if (watchers.get(file) === watcher) watchers.delete(file)
      }
      watcher.on('error', detach)
      watchers.set(file, watcher)
    } catch {
      /* Missing WAL or unsupported NAS mount. Polling stays active. */
    }
  }
  function attach() {
    // Directory watchers may miss in-place SQLite writes on macOS and NAS mounts.
    monitor(path + '-wal')
    monitor(path)
  }
  return function subscribe(listener: Listener) {
    if (!listeners.size) {
      attach()
      fallback = setInterval(() => {
        attach()
        deliver()
      }, interval)
      fallback.unref()
    }
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
      if (listeners.size) return
      for (const watcher of watchers.values()) watcher.close()
      watchers.clear()
      clearInterval(fallback)
      clearTimeout(wake)
      wake = undefined
    }
  }
}
