import { getLocale, messages } from '../i18n'
import { BASE } from './urls'

let csrfToken: string | null = null
let cookieSession = false

/** Keeps what later requests need of the session the server described. */
export function rememberSession(session: { csrfToken: string; authenticated: boolean }) {
  csrfToken = session.csrfToken
  cookieSession = session.authenticated
}
export const forgetSession = () => { cookieSession = false }
export const isLoggedIn = () => cookieSession

/** Tells the application that a folder or document is no longer accessible, so it reads the library again. */
export const announceAccessChange = () => { window.dispatchEvent(new Event('agentrag:access-changed')) }

const csrfHeader = (): Record<string, string> => csrfToken ? { 'X-CSRF-TOKEN': csrfToken } : {}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(BASE + path, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'Accept-Language': getLocale(),
      ...csrfHeader(),
    },
  })
  // Refusals of the library, wiki and admin pages concern that page alone, not the access to the sources.
  await checkResponse(res, path !== '/api/library' && !path.startsWith('/api/wikis') && !path.startsWith('/api/admin'))
  const text = await res.text()
  return text ? JSON.parse(text) as T : undefined as T
}

async function checkResponse(res: Response, invalidateAccess = true) {
  if (res.ok) return
  if (res.status === 401 && isLoggedIn()) {
    forgetSession()
    window.dispatchEvent(new Event('agentrag:unauthorized'))
  }
  const problem = await readProblem(res)
  if (invalidateAccess && ([403, 404].includes(res.status) || (res.status === 409 && problem.code === 'sources_changed'))) announceAccessChange()
  throw Object.assign(new Error(problem.message ?? defaultMessage(res.status)), {
    status: res.status, code: problem.code, retryAfterUtc: problem.retryAfterUtc,
  })
}

/** What the server says of a refusal. Its own text is used only when it is a problem document: never expose server HTML or stack traces. */
async function readProblem(res: Response): Promise<{ message?: string; code?: string; retryAfterUtc?: string }> {
  try {
    const problem = await res.json()
    const details = Object.values(problem.errors ?? {}).flat().filter(value => typeof value === 'string')
    return {
      message: details.length ? details.join(' ') : problem.detail || undefined,
      code: typeof problem.code === 'string' ? problem.code : undefined,
      retryAfterUtc: typeof problem.retryAfterUtc === 'string' ? problem.retryAfterUtc : undefined,
    }
  } catch { return {} }
}

function defaultMessage(status: number) {
  const errors = messages().errors
  if (status === 401) return errors.unauthorized
  if (status === 429) return errors.tooManyRequests
  return [502, 503, 504].includes(status) ? errors.unavailable : errors.generic
}

/** Query string of the parameters that have a value. */
export const query = (params: Record<string, string | number | boolean | undefined | null>) => {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
  const text = search.toString()
  return text ? '?' + text : ''
}

/** Reads an NDJSON answer event by event. */
export async function* streamEvents<T>(path: string, body: unknown, signal?: AbortSignal, method: 'GET' | 'POST' = 'POST'): AsyncGenerator<T> {
  const hasBody = method !== 'GET'
  const res = await fetch(BASE + path, {
    method,
    credentials: 'include',
    headers: { 'Accept-Language': getLocale(), ...(!hasBody || body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...csrfHeader() },
    // oxlint-disable-next-line unicorn/no-invalid-fetch-options -- body is undefined whenever the method is GET
    body: !hasBody ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    signal,
  })
  await checkResponse(res)
  if (!res.body || !res.headers.get('Content-Type')?.includes('application/x-ndjson'))
    throw new Error(messages().errors.noStream)
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let pending = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      pending += decoder.decode(value, { stream: !done })
      let newline: number
      while ((newline = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, newline)
        pending = pending.slice(newline + 1)
        if (line.trim()) yield JSON.parse(line) as T
      }
      if (done) {
        if (pending.trim()) yield JSON.parse(pending) as T
        return
      }
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
