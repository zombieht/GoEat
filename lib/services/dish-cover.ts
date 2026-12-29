import 'server-only'
import { db } from '@/lib/db/client'
import { deleteImage, saveImage } from '@/lib/images'
import { generateCover } from '@/lib/llm/cover'
import { getStoredImageConfig } from '@/lib/llm/settings'
import { nowSec } from '@/lib/time'
import {
  claimCover,
  coverFailure,
  LEASE_SECONDS,
  nextCoverAvailableAt,
  renewCover,
  settleCover,
  type CoverTask,
} from './cover-queue'

const worker = globalThis as typeof globalThis & {
  __goeatCoverTimer?: NodeJS.Timeout
  __goeatCoverBusy?: boolean
}

export function needsCover(imagePath: string | null) {
  if (imagePath) return false
  const config = getStoredImageConfig()
  return config.enabled && !!config.model.trim()
}

async function processCover(
  task: CoverTask,
  config: ReturnType<typeof getStoredImageConfig>,
) {
  const heartbeat = setInterval(
    () => {
      try {
        if (!renewCover(db, task, nowSec())) clearInterval(heartbeat)
      } catch {
        console.warn('[dish-cover] 续租失败', task.dish.id)
      }
    },
    (LEASE_SECONDS * 1000) / 3,
  )
  heartbeat.unref()
  let path: string | undefined
  try {
    const image = await generateCover(config, task.dish)
    path = await saveImage(image, 'dishes')
    if (settleCover(db, task, { path }, nowSec())) path = undefined
  } catch (error) {
    const failure = coverFailure(error)
    settleCover(db, task, { failure }, nowSec())
    console.warn('[dish-cover]', task.dish.id, task.attempts, failure.code)
  } finally {
    clearInterval(heartbeat)
    if (path) await deleteImage(path)
  }
}

function scheduleWake(delayMs: number) {
  worker.__goeatCoverTimer = setTimeout(wakeCoverWorker, delayMs)
  worker.__goeatCoverTimer.unref()
}

async function drainQueue() {
  worker.__goeatCoverBusy = true
  try {
    // 仅生图期间让出执行权。此时收到的唤醒请求会在下一轮检查时处理。
    while (true) {
      const nextAt = nextCoverAvailableAt(db)
      if (nextAt === null) return
      const config = getStoredImageConfig()
      if (!config.enabled || !config.model.trim()) return
      const now = nowSec()
      if (nextAt > now) {
        scheduleWake(Math.min(600_000, Math.max(1000, (nextAt - now) * 1000)))
        return
      }
      const task = claimCover(db, now)
      if (task) await processCover(task, config)
    }
  } catch {
    console.error('[dish-cover] 队列处理失败，稍后重新检查')
    scheduleWake(LEASE_SECONDS * 1000)
  } finally {
    worker.__goeatCoverBusy = false
  }
}

export function wakeCoverWorker() {
  if (worker.__goeatCoverBusy) return
  clearTimeout(worker.__goeatCoverTimer)
  worker.__goeatCoverTimer = undefined
  void drainQueue()
}

export function startCoverWorker() {
  wakeCoverWorker()
}
