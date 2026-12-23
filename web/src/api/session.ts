import { forgetSession, isLoggedIn, rememberSession, request } from './client'

export type AccountType = 'standard' | 'test' | 'admin'
/** `accountType`: test and admin accounts have no quota; admins also manage the others. */
export interface Session { authenticated: boolean; googleEnabled: boolean; googleLinked: boolean; csrfToken: string; accountType?: AccountType | null }
export async function loadSession(): Promise<Session> {
  const session = await request<Session>('/api/auth/session')
  rememberSession(session)
  return session
}

// Password sign-in kept a bearer token here; sessions are now cookies only.
try { localStorage.removeItem('token') } catch { /* Storage may be unavailable; nothing to clean then. */ }

export const logout = async () => {
  if (isLoggedIn()) await request<void>('/api/auth/logout', { method: 'POST' })
  forgetSession()
}

/** Sends a sign-in link to the address; the server answers the same way whether or not an account uses it. */
export const requestEmailLink = (email: string) =>
  request<void>('/api/auth/email-link', { method: 'POST', body: JSON.stringify({ email }) })
