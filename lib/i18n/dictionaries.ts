import type { Locale } from './config'
import { zh } from './zh'
import { en } from './en'

export type Messages = Record<string, string>

export { zh, en }

export const dictionaries: Record<Locale, Messages> = { zh, en }
