import { useEffect, useState } from 'react'
import type { SubmitEvent } from 'react'
import { ArrowRightIcon, EnvelopeSimpleIcon } from '@phosphor-icons/react'
import { Brand } from '../../components/Brand'
import { Mascot } from '../../components/Mascot'
import { LanguageSelect } from '../../components/LanguageSelect'
import { useI18n } from '../../i18n'
import { SiteFooter } from '../../components/SiteFooter'
import { Landing } from './Landing'
import { Button, Field, Notice } from '../../components/ui'
import * as api from '../../api'

/** Seconds before another link can be sent to the same address, so that one click does not flood the mailbox. */
const RESEND_DELAY = 60

/**
 * Passwordless sign-in: the address receives a link, and following it opens the session (and creates the account the
 * first time) on the server, which then comes back to the app already signed in.
 */
export function Login({ googleEnabled = false, sessionError = '', onRetrySession }: {
  googleEnabled?: boolean; sessionError?: string; onRetrySession?: () => void
}) {
  const { t } = useI18n()
  const [email, setEmail] = useState('')
  const [sentTo, setSentTo] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [resent, setResent] = useState(false)
  const [cooldown, setCooldown] = useState(0)

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setTimeout(() => setCooldown(cooldown - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [cooldown])

  async function send(address: string, again: boolean) {
    setBusy(true); setError(''); setResent(false)
    try {
      await api.requestEmailLink(address)
      setSentTo(address)
      setResent(again)
      setCooldown(RESEND_DELAY)
    } catch (failure) { setError(api.errorMessage(failure)) }
    finally { setBusy(false) }
  }

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    // Password managers and autofill can fill the DOM without updating React's input state.
    void send(String(new FormData(e.currentTarget).get('email') ?? '').trim(), false)
  }

  return <div className="flex min-h-dvh flex-col">
    <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-canvas focus:p-3">{t.login.skip}</a>
    <header className="mx-6 flex items-center justify-between gap-4 border-b border-line py-5 sm:mx-10 sm:py-7 lg:mx-16">
      <Brand /><div className="flex min-w-0 items-center gap-5"><span className="hidden text-xs tracking-wide text-muted md:block">{t.login.tagline}</span><LanguageSelect className="w-36" /></div>
    </header>
    <main id="main" className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-6 py-12 sm:px-10 sm:py-16 lg:grid lg:grid-cols-2 lg:items-center lg:gap-16 lg:px-16">
      <section className="mx-auto mb-10 w-full max-w-sm lg:mb-0 lg:max-w-none" aria-labelledby="intro-title">
        <Mascot scene="hero" className="mb-6 w-28 motion-safe:animate-enter sm:w-36" />
        <p className="eyebrow mb-5 motion-safe:animate-enter">{t.login.eyebrow}</p>
        <h1 id="intro-title" className="hero-title font-display text-[clamp(2.65rem,8vw,4.4rem)] leading-[1.03] tracking-[-0.035em]">{t.login.heroTitle}<br /><span className="text-accent">{t.login.heroAccent}</span></h1>
        <p className="mt-5 max-w-sm text-[15px] leading-7 text-muted sm:text-base">{t.login.heroText}</p>
        <a href={api.publicPageUrl('/connect')} target="_blank" rel="noopener noreferrer" className="mt-6 inline-flex min-h-11 items-center gap-2 text-sm font-medium underline decoration-line underline-offset-4 hover:decoration-ink">{t.login.connectAssistant}<span className="sr-only">{t.common.opensInNewTab}</span><ArrowRightIcon size={16} aria-hidden /></a>
      </section>
      <section className="mx-auto w-full max-w-sm lg:max-w-md lg:border-l lg:border-line lg:pl-12" aria-labelledby="auth-title">
        {sentTo ? <div role="status">
          <EnvelopeSimpleIcon size={32} className="mb-4 text-accent" aria-hidden />
          <h2 id="auth-title" className="mb-2 text-2xl font-semibold tracking-tight">{t.login.checkInbox}</h2>
          <p className="mb-2 text-sm leading-6 text-muted">{t.login.sentTo(sentTo)}</p>
          <p className="mb-6 text-sm leading-6 text-muted">{t.login.sentHint}</p>
          {resent && <p className="mb-4 text-sm text-accent">{t.login.resent}</p>}
          {error && <div className="mb-4"><Notice>{error}</Notice></div>}
          <div className="space-y-3">
            <Button variant="secondary" className="w-full" busy={busy} disabled={cooldown > 0} onClick={() => void send(sentTo, true)}>{cooldown > 0 ? t.login.resendIn(cooldown) : t.login.resend}</Button>
            <Button variant="secondary" className="w-full" disabled={busy} onClick={() => { setSentTo(''); setError(''); setResent(false) }}>{t.login.otherAddress}</Button>
          </div>
        </div> : <>
          <h2 id="auth-title" className="mb-2 text-2xl font-semibold tracking-tight">{t.login.title}</h2>
          <p className="mb-7 text-sm leading-6 text-muted">{t.login.subtitle}</p>
          {sessionError && <div className="mb-6 space-y-2"><Notice>{sessionError} {t.login.googleUnavailable}</Notice><Button variant="secondary" onClick={onRetrySession}>{t.login.retryConnection}</Button></div>}
          {googleEnabled && <><a href={api.googleSignInUrl()} className="flex min-h-11 w-full items-center justify-center gap-2.5 rounded-control border border-line bg-white px-4 py-2.5 text-sm font-medium text-[#1f1f1f] hover:bg-[#f2f2f2]"><img src="/images/google-g.png" alt="" aria-hidden="true" width={20} height={20} className="size-5 shrink-0" />{t.login.continueWithGoogle}</a><p className="my-5 text-center text-xs text-muted">{t.login.orEmail}</p></>}
          <form onSubmit={submit} className="space-y-5">
            <Field label={t.login.email} name="email" type="email" autoComplete="email" placeholder={t.login.emailPlaceholder} required maxLength={256} value={email} onChange={e => setEmail(e.target.value)} disabled={busy} />
            {error && <Notice>{error}</Notice>}
            <Button type="submit" className="w-full" busy={busy}>{t.login.sendLink}{!busy && <ArrowRightIcon size={18} aria-hidden />}</Button>
          </form>
          <p className="mt-6 text-sm leading-6 text-muted">{t.login.newAccountNote}</p>
        </>}
      </section>
    </main>
    <Landing />
    <SiteFooter />
  </div>
}
