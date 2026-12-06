import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { CheckIcon, CopyIcon } from '@phosphor-icons/react'
import { useI18n } from '../i18n'

/**
 * A piece of code or an address to paste elsewhere: read-only, in a monospaced field that selects itself on focus,
 * with a copy button inside it, on the right. Under it, `hint` until a copy, then whether it worked. The clipboard API
 * first; where the browser refuses it, the older copy of the selected field.
 */
export function CopyField({ value, label, hint, className = '' }: { value: string; label: string; hint?: ReactNode; className?: string }) {
  const { t } = useI18n()
  const id = useId()
  const field = useRef<HTMLInputElement>(null)
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle')
  useEffect(() => {
    if (copy !== 'copied') return
    const timer = window.setTimeout(() => setCopy('idle'), 2000)
    return () => window.clearTimeout(timer)
  }, [copy])

  const copyValue = async () => {
    try { await navigator.clipboard.writeText(value); setCopy('copied'); return } catch { /* falls back below */ }
    field.current?.select()
    setCopy(document.execCommand?.('copy') ? 'copied' : 'failed')
  }

  const status = copy === 'copied' ? t.common.copied : copy === 'failed' ? t.common.copyFailed : hint
  return <div className={className}>
    <label htmlFor={id} className="text-xs font-medium text-muted">{label}</label>
    <div className="relative mt-1.5">
      <input ref={field} id={id} readOnly value={value} onFocus={event => event.currentTarget.select()} spellCheck={false}
        className="min-h-11 w-full rounded-control border border-line bg-canvas py-2 pr-12 pl-3 font-mono text-sm text-ink focus:border-accent focus:outline-2 focus:outline-offset-2 focus:outline-accent" />
      <button type="button" onClick={copyValue} aria-label={copy === 'copied' ? t.common.copied : t.common.copy} title={t.common.copy}
        className="absolute top-1/2 right-1.5 flex size-8 -translate-y-1/2 items-center justify-center rounded-control text-muted transition-colors after:absolute after:-inset-1.5 hover:bg-subtle hover:text-ink">
        {copy === 'copied' ? <CheckIcon size={17} weight="bold" className="text-accent" aria-hidden /> : <CopyIcon size={17} aria-hidden />}
      </button>
    </div>
    <p role="status" className={`mt-1.5 min-h-5 text-xs leading-5 ${copy === 'failed' ? 'text-danger' : copy === 'copied' ? 'font-medium text-accent' : 'text-muted'}`}>{status}</p>
  </div>
}
