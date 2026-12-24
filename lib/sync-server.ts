import 'server-only'
import { DB_PATH } from './env'
import { createChangeFeed } from './change-feed'
import { db } from './db/client'
import { syncClock } from './db/schema'
import { revision, type View, type Clock } from './sync'

function readClock(): Clock {
  return Object.fromEntries(
    db
      .select()
      .from(syncClock)
      .all()
      .map((row) => [row.scope, row.revision]),
  )
}

export function pageRevision(view: View) {
  return revision(view, readClock())
}

export const subscribe = createChangeFeed(DB_PATH, readClock)
