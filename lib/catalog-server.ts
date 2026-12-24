import 'server-only'
import { db } from './db/client'
import { readCatalog } from './catalog-page'
import { pageRevision } from './sync-server'
import { cachedView } from './view-cache'

export function getCatalog() {
  return db.transaction(() => {
    const version = pageRevision('dishes')
    return cachedView('catalog', version, () =>
      readCatalog(db.$client, version),
    )
  })
}
