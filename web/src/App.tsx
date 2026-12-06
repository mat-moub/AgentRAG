import { useEffect, useState } from 'react'
import { Login } from './features/auth/Login'
import { Workspace } from './features/workspace/Workspace'
import * as api from './api'
import { Notice } from './components/ui'
import { useI18n } from './i18n'

export default function App() {
  // Subscribing here renders the whole interface again when the language changes.
  const { t } = useI18n()
  const [loggedIn, setLoggedIn] = useState(api.isLoggedIn())
  const [ready, setReady] = useState(false)
  const [session, setSession] = useState<api.Session | null>(null)
  const [error, setError] = useState('')
  const [sessionError, setSessionError] = useState('')
  const [sessionAttempt, setSessionAttempt] = useState(0)
  useEffect(() => {
    let active = true
    api.loadSession().then(value => {
      if (active) { setSession(value); setLoggedIn(api.isLoggedIn()) }
    }).catch(e => { if (active) setSessionError(api.errorMessage(e)) })
      .finally(() => { if (active) setReady(true) })
    const expired = () => setLoggedIn(false)
    window.addEventListener('agentrag:unauthorized', expired)
    return () => { active = false; window.removeEventListener('agentrag:unauthorized', expired) }
  }, [sessionAttempt])
  if (!ready) return <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6">
    <img src={`${import.meta.env.BASE_URL}brand/terrier-head.png`} alt="" aria-hidden="true" width="64" height="64" className="size-16 object-contain motion-safe:animate-pulse" />
    <p role="status" className="text-sm text-muted">{t.app.loadingSession}</p>
  </div>
  return <>{error && <Notice>{error}</Notice>}{loggedIn
    ? <Workspace googleEnabled={session?.googleEnabled} googleLinked={session?.googleLinked} onLogout={() => {
      api.logout().then(() => { setError(''); setLoggedIn(false) }).catch(e => setError(api.errorMessage(e)))
    }} />
    : <Login googleEnabled={session?.googleEnabled} sessionError={sessionError} onRetrySession={() => {
      setSessionError(''); setReady(false); setSessionAttempt(value => value + 1)
    }} onDone={() => setLoggedIn(true)} />}</>
}
