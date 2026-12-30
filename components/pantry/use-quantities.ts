import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { PantryItem } from '@/lib/db/schema'
import {
  adjustQuantities,
  createPantryBatch,
  type Adjustment,
} from '@/lib/pantry-batch'

type Result = {
  before: string
  version: string
  quantities: [string, number][]
}

export function useQuantities(items: PantryItem[], version: string) {
  const router = useRouter()
  const [pending, setPending] = useState<Adjustment[]>([])
  const [failed, setFailed] = useState(false)
  const [saved, setSaved] = useState({
    version,
    values: new Map<string, number>(),
  })
  if (Number(version) > Number(saved.version)) {
    setSaved({ version, values: new Map() })
  }

  const [batch] = useState(() => {
    let failures = 0
    const queue = createPantryBatch(async (changes) => {
      try {
        const response = await fetch('/api/pantry/adjust', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-GoEat': 'pantry' },
          body: JSON.stringify(changes),
          keepalive: true,
        })
        if (!response.ok) throw Error('Pantry update failed')
        const result: Result = await response.json()
        setSaved((current) => {
          // 有其他设备的写入时保留旧版本号，让 LiveSync 补齐中间变化。
          if (Number(current.version) >= Number(result.version)) return current
          const values = new Map(current.values)
          for (const [id, quantity] of result.quantities)
            values.set(id, quantity)
          return {
            version:
              current.version === result.before
                ? result.version
                : current.version,
            values,
          }
        })
      } catch {
        failures++
        setFailed(true)
        router.refresh()
      } finally {
        setPending((current) => current.slice(changes.length))
      }
    })
    return {
      ...queue,
      // 批处理会自行捕获网络错误，清理时不能忽略在途请求失败。
      async flushBeforeClear() {
        const before = failures
        await queue.flush()
        if (failures !== before) throw new Error('库存同步失败')
      },
    }
  })

  useEffect(() => {
    const flush = () => {
      void batch.flush()
    }
    const hide = () => {
      if (document.hidden) flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', hide)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', hide)
      flush()
    }
  }, [batch])

  const base = useMemo(
    () => new Map(items.map((item) => [item.id, item.quantity])),
    [items],
  )
  const overrides = useMemo(() => {
    const values = new Map(saved.values)
    const next = adjustQuantities(
      pending,
      (id) => values.get(id) ?? base.get(id) ?? 0,
    )
    for (const [id, quantity] of next) values.set(id, quantity)
    return values
  }, [base, pending, saved])

  const bump = useCallback(
    (id: string, delta: -1 | 1) => {
      setFailed(false)
      const change = { id, delta }
      setPending((current) => [...current, change])
      batch.push(change)
    },
    [batch],
  )

  return {
    overrides,
    bump,
    failed,
    saving: pending.length > 0,
    flush: batch.flush,
    flushBeforeClear: batch.flushBeforeClear,
    revision: saved.version,
  }
}
