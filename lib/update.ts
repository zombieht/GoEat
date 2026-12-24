import 'server-only'
import { existsSync } from 'node:fs'
import {
  currentContainer,
  engine,
  launch,
  repository,
  running,
  socket,
} from '@/updater/engine.mjs'
import { APP_VERSION } from './version'

import { latestDigest } from '@/updater/registry.mjs'

type Reason =
  | 'no-socket'
  | 'permission'
  | 'unreachable'
  | 'unsupported'
  | 'registry'
  | 'changed'
  | 'busy'
export type UpdateCheck =
  | {
      ok: true
      latest: string
      hasUpdate: boolean
      current: string
      busy: boolean
    }
  | { ok: false; reason: Reason }

export async function updateStatus() {
  const api = await engine()
  const current = await currentContainer(api)
  if (!current) throw Error('Unsupported deployment')
  const info = await api('GET', '/images/' + current.Image + '/json')
  const prefix = repository + '@'
  const digests: string[] = (info.RepoDigests || [])
    .filter((d: string) => d.startsWith(prefix))
    .map((d: string) => d.slice(prefix.length))
  return { api, current, digests, busy: await running(api) }
}

export async function checkForUpdate(expected?: string): Promise<UpdateCheck> {
  if (!existsSync(socket)) return { ok: false, reason: 'no-socket' }
  try {
    const { api, current, digests, busy } = await updateStatus()
    const latest = await latestDigest().catch(() => null)
    if (!latest) return { ok: false, reason: 'registry' }
    const hasUpdate = !digests.includes(latest)
    if (expected !== undefined) {
      if (busy) return { ok: false, reason: 'busy' }
      if (latest !== expected || !hasUpdate)
        return { ok: false, reason: 'changed' }
      await launch(api, current, latest)
    }
    return {
      ok: true,
      latest,
      hasUpdate,
      current: APP_VERSION,
      busy: busy || expected !== undefined,
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EACCES')
      return { ok: false, reason: 'permission' }
    return {
      ok: false,
      reason:
        (e as Error).message === 'Unsupported deployment'
          ? 'unsupported'
          : 'unreachable',
    }
  }
}
