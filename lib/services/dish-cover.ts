import 'server-only'
import { db } from '@/lib/db/client'
import { deleteImage, saveImage } from '@/lib/images'
import { generateCover } from '@/lib/llm/cover'
import { getStoredImageConfig } from '@/lib/llm/settings'
import { nowSec } from '@/lib/time'
import {
  claimCover,
  coverFailure,
  hasDueCover,
  LEASE_SECONDS,
  renewCover,
  settleCover,
} from './cover-queue'

const worker = globalThis as typeof globalThis & {
  __goeatCoverTimer?: NodeJS.Timeout
  __goeatCoverBusy?: boolean
}

async function processNext() {
  if (!hasDueCover(db, nowSec())) return
  const config = getStoredImageConfig()
  if (!config.enabled || !config.model) return
  const task = claimCover(db, nowSec())
  if (!task) return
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

async function poll() {
  if (worker.__goeatCoverBusy) return
  worker.__goeatCoverBusy = true
  try {
    await processNext()
  } catch {
    console.error('[dish-cover] 队列处理失败，稍后重新检查')
  } finally {
    worker.__goeatCoverBusy = false
  }
}

export function startCoverWorker() {
  if (worker.__goeatCoverTimer) return
  worker.__goeatCoverTimer = setInterval(() => void poll(), 2000)
  worker.__goeatCoverTimer.unref()
  void poll()
}
