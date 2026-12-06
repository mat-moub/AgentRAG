import { useState } from 'react'
import type { SubmitEvent } from 'react'
import { ArrowRightIcon, EyeIcon, EyeSlashIcon } from '@phosphor-icons/react'
import { Brand } from '../../components/Brand'
import { Mascot } from '../../components/Mascot'
import { LanguageSelect } from '../../components/LanguageSelect'
import { useI18n } from '../../i18n'
import { SiteFooter } from '../../components/SiteFooter'
import { Landing } from './Landing'
import { Button, Field, IconButton, Notice } from '../../components/ui'
import * as api from '../../api'

export function Login({ onDone, googleEnabled = false, sessionError = '', onRetrySession }: {
  onDone: () => void; googleEnabled?: boolean; sessionError?: string; onRetrySession?: () => void
}) {
  const { t } = useI18n()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [registered, setRegistered] = useState(false)
  const registering = mode === 'register'

  async function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    // Password managers can fill the DOM without updating React's input state.
    const fields = new FormData(e.currentTarget)
    const submittedEmail = String(fields.get('email') ?? '').trim()
    const submittedPassword = String(fields.get('password') ?? '')
    setBusy(true); setError('')
    try {
      if (registering && !registered) {
        await api.register(submittedEmail, submittedPassword)
        setRegistered(true)
      }
      await api.login(submittedEmail, submittedPassword)
      onDone()
    } catch (failure) { setError(api.errorMessage(failure)) }
    finally { setBusy(false) }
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
        <h2 id="auth-title" className="mb-2 text-2xl font-semibold tracking-tight">{registering ? t.login.createTitle : t.login.welcomeBack}</h2>
        <p className="mb-7 text-sm leading-6 text-muted">{registering ? t.login.createSubtitle : t.login.signInSubtitle}</p>
        {sessionError && <div className="mb-6 space-y-2"><Notice>{sessionError} {t.login.googleUnavailable}</Notice><Button variant="secondary" onClick={onRetrySession}>{t.login.retryConnection}</Button></div>}
        {googleEnabled && <><a href={api.googleSignInUrl()} className="flex min-h-11 w-full items-center justify-center gap-2.5 rounded-control border border-line bg-white px-4 py-2.5 text-sm font-medium text-[#1f1f1f] hover:bg-[#f2f2f2]"><img src="/images/google-g.png" alt="" aria-hidden="true" width={20} height={20} className="size-5 shrink-0" />{t.login.continueWithGoogle}</a><p className="my-5 text-center text-xs text-muted">{t.login.orPassword}</p></>}
        <form onSubmit={submit} className="space-y-5">
          <Field label={t.login.email} name="email" type="email" autoComplete="username" placeholder={t.login.emailPlaceholder} required maxLength={254} value={email} onChange={e => { setEmail(e.target.value); setRegistered(false) }} disabled={busy} />
          <div className="relative">
            <Field label={t.login.password} name="password" type={visible ? 'text' : 'password'} autoComplete={registering ? 'new-password' : 'current-password'} placeholder={t.login.passwordPlaceholder} required value={password} onChange={e => { setPassword(e.target.value); setRegistered(false) }} disabled={busy} hint={registering ? t.login.passwordHint : undefined} style={{ paddingRight: '3.5rem' }} />
            <IconButton label={visible ? t.login.hidePassword : t.login.showPassword} onClick={() => setVisible(!visible)} className="absolute top-8 right-1" aria-pressed={visible}>{visible ? <EyeSlashIcon size={20} /> : <EyeIcon size={20} />}</IconButton>
          </div>
          {registered && <p role="status" className="text-sm text-accent">{t.login.accountCreated}</p>}
          {error && <Notice>{error}</Notice>}
          <Button type="submit" className="w-full" busy={busy}>{registering && !registered ? t.login.createAccount : t.login.signIn}{!busy && <ArrowRightIcon size={18} aria-hidden />}</Button>
        </form>
        <p className="mt-6 text-sm leading-6 text-muted">{registering ? t.login.alreadyHaveAccount : t.login.newHere}{' '}<button type="button" className="min-h-11 font-medium text-ink underline decoration-line underline-offset-4 hover:decoration-ink disabled:opacity-50" disabled={busy} onClick={() => { setMode(registering ? 'login' : 'register'); setError(''); setRegistered(false) }}>{registering ? t.login.signIn : t.login.createAnAccount}</button></p>
      </section>
    </main>
    <Landing />
    <SiteFooter />
  </div>
}
