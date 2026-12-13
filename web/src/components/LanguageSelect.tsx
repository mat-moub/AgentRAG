import { TranslateIcon } from '@phosphor-icons/react'
import { locales, useI18n } from '../i18n'
import type { Locale } from '../i18n'
import { Select } from './Select'

/** Switches the interface language; the choice is kept in this browser. */
export function LanguageSelect({ id, className }: { id?: string; className?: string }) {
  const { t, locale, setLocale } = useI18n()
  return <Select id={id} label={t.common.language} value={locale} className={className} compact
    options={locales.map(({ code, name }) => ({ value: code, label: name, short: code.toUpperCase(), icon: <TranslateIcon size={18} /> }))}
    onValueChange={next => setLocale(next as Locale)} />
}
