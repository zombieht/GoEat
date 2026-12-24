import { engine } from './engine.mjs'
import { replace } from './replace.mjs'
import { setTimeout as delay } from 'node:timers/promises'

// Let the web process acknowledge the request before replacing it.
await delay(2000)
await replace(await engine(), process.argv[2], process.argv[3])
