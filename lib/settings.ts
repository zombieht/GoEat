import 'server-only'
import { db } from '@/lib/db/client'
import { bumpCoverRevision } from '@/lib/db/cover-revision'
import { settings } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'
import { TIMEZONE } from '@/lib/env'

export type FamilySettings = {
  shoppingEnabled: boolean
  familyName: string
  joinCode: string
  registrationOpen: boolean
  timezone: string
}

const DEFAULTS: FamilySettings = {
  shoppingEnabled: false,
  familyName: '我家',
  joinCode: '',
  registrationOpen: true,
  timezone: TIMEZONE,
}

export function getSetting(key: string): string | null {
  const row = db
    .select()
    .from(settings)
    .where(eq(settings.key, key))
    .get()
  return row?.value ?? null
}

export function setSetting(key: string, value: string): void {
  db.insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } })
    .run()
}

export function setSettings(
  values: ReadonlyArray<readonly [key: string, value: string]>,
): void {
  db.transaction((tx) => {
    for (const [key, value] of values) {
      tx.insert(settings)
        .values({ key, value })
        .onConflictDoUpdate({ target: settings.key, set: { value } })
        .run()
      if (key === 'llm.image.enabled') tx.run(bumpCoverRevision)
    }
  })
}

export function getSettingsMap(): Map<string, string> {
  const rows = db.select().from(settings).all()
  return new Map(rows.map((r) => [r.key, r.value ?? '']))
}

export function getSettings(map?: ReadonlyMap<string, string>): FamilySettings {
  const values = map ?? getSettingsMap()
  return {
    shoppingEnabled: values.get('shoppingEnabled') === '1',
    familyName: values.get('familyName') || DEFAULTS.familyName,
    joinCode: values.get('joinCode') ?? DEFAULTS.joinCode,
    registrationOpen:
      (values.get('registrationOpen') ?? '1') === '1',
    timezone: values.get('timezone') || DEFAULTS.timezone,
  }
}
