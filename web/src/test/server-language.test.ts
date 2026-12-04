import { afterEach, describe, expect, it, vi } from 'vitest'
import { chat, googleSignInUrl, publicPageUrl } from '../api'
import { localeCookie, setLocale } from '../i18n'

const cookieLanguage = () => document.cookie.split('; ').find(cookie => cookie.startsWith(localeCookie + '='))?.split('=')[1]

describe('server language', () => {
  afterEach(() => { setLocale('en'); vi.unstubAllGlobals() })

  it('shares the interface language with the server pages through a cookie', () => {
    setLocale('es')
    expect(cookieLanguage()).toBe('es')
    setLocale('fr')
    expect(cookieLanguage()).toBe('fr')
  })

  it('opens the server pages in the interface language', () => {
    setLocale('fr')
    expect(publicPageUrl('/privacy')).toMatch(/\/privacy\?lang=fr$/)
    expect(googleSignInUrl()).toMatch(/\/account\/google\/start\?lang=fr$/)
  })

  it('asks the API for messages in the interface language', async () => {
    setLocale('es')
    const fetch = vi.fn().mockResolvedValue(new Response('{"type":"completed"}\n', { headers: { 'Content-Type': 'application/x-ndjson' } }))
    vi.stubGlobal('fetch', fetch)
    await chat('Pregunta', vi.fn())
    expect(fetch.mock.calls[0][1].headers['Accept-Language']).toBe('es')
  })

  it('recognises changed sources by their code, whatever the language of the message', async () => {
    setLocale('fr')
    const changed = vi.fn()
    window.addEventListener('agentrag:access-changed', changed)
    const detail = 'Vos sources ou vos accès ont changé. Commencez une nouvelle conversation.'
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ status: 409, detail, code: 'sources_changed' }, { status: 409 })))
    await expect(chat('Question', vi.fn(), { history: [{ role: 'user', content: 'Avant' }] })).rejects.toThrow(detail)
    expect(changed).toHaveBeenCalledOnce()

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ status: 409, detail: 'Confirmez le changement.' }, { status: 409 })))
    await expect(chat('Question', vi.fn())).rejects.toThrow('Confirmez le changement.')
    expect(changed).toHaveBeenCalledOnce()
    window.removeEventListener('agentrag:access-changed', changed)
  })
})
