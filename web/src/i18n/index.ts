import { useSyncExternalStore } from 'react'
import { en } from './en'
import type { Messages } from './en'
import { es } from './es'
import { fr } from './fr'

export type { Messages } from './en'
export type Locale = 'en' | 'fr' | 'es'

/** Each language is named in itself, so a visitor finds their own whatever the current language. */
export const locales: { code: Locale; name: string }[] = [
  { code: 'en', name: 'English' },
  { code: 'fr', name: 'Français' },
  { code: 'es', name: 'Español' },
]

const dictionaries: Record<Locale, Messages> = { en, fr, es }
const storageKey = 'agentrag:locale'
const isLocale = (value: unknown): value is Locale => locales.some(locale => locale.code === value)

/** The language chosen before, else the first of the browser's languages that the interface speaks, else English. */
export function detectLocale(): Locale {
  try {
    const stored = localStorage.getItem(storageKey)
    if (isLocale(stored)) return stored
  } catch { /* Storage can be blocked: fall back to the browser's languages. */ }
  const preferred = typeof navigator === 'undefined' ? [] : navigator.languages?.length ? navigator.languages : [navigator.language]
  for (const tag of preferred) {
    const code = tag?.toLowerCase().split('-')[0]
    if (isLocale(code)) return code
  }
  return 'en'
}

let current: Locale = detectLocale()
const listeners = new Set<() => void>()

/** Read by the server so its sign-in and information pages open in the same language (see AgentRagLocalization). */
export const localeCookie = 'agentrag.locale'

/** Screen readers, spell checkers, the browser tab and the server pages follow the interface language. */
function applyToDocument() {
  if (typeof document === 'undefined') return
  document.documentElement.lang = current
  document.title = dictionaries[current].app.documentTitle
  document.cookie = `${localeCookie}=${current}; path=/; max-age=31536000; samesite=lax`
}
applyToDocument()

export const getLocale = () => current

export function setLocale(next: Locale) {
  if (next === current) return
  current = next
  try { localStorage.setItem(storageKey, next) } catch { /* The choice then lasts until the page is reloaded. */ }
  applyToDocument()
  for (const listener of listeners) listener()
}

/** The texts of the current language, for code outside components (API errors, labels of pure helpers). */
export const messages = (): Messages => dictionaries[current]

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** The current language and its texts; the component renders again when the language changes. */
export function useI18n() {
  const locale = useSyncExternalStore(subscribe, getLocale, getLocale)
  return { locale, t: dictionaries[locale], setLocale }
}

/** Dates and numbers follow the interface language, not only the browser's. */
export const formatDateTime = (value: string | number | Date) => new Date(value).toLocaleString(current)
/** To the minute, for a line where the exact second does not matter. */
export const formatDateTimeShort = (value: string | number | Date) => new Date(value).toLocaleString(current, { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
export const formatDate = (value: string | number | Date) => new Date(value).toLocaleDateString(current)
export const formatNumber = (value: number, options?: Intl.NumberFormatOptions) => value.toLocaleString(current, options)
/** The server counts in US dollars, as the models are billed; people read euros, at this approximate rate. */
const USD_PER_EURO = 1.07
export const usdToEuros = (usd: number) => usd / USD_PER_EURO
/** In dollars and cents, what the server stores for an amount typed in euros. */
export const eurosToUsd = (euros: number) => Math.round(euros * USD_PER_EURO * 100) / 100
/** An amount in dollars shown in euros; those under `small` keep four decimals, so a single model call is not shown as zero. */
export const formatEuros = (usd: number, small = 0.01) => {
  const euros = usdToEuros(usd)
  return formatNumber(euros, { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: euros > 0 && euros < small ? 4 : 2 })
}
