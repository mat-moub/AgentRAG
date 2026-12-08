import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { errorMessage } from '../api'
import { formatDuration } from '../features/documents/ingestionTiming'
import { Login } from '../features/auth/Login'
import { edgeSentence } from '../features/wiki/wikiGraphStyle'
import { wikiStageCount } from '../features/wiki/wikiProgress'
import { detectLocale, getLocale, setLocale } from '../i18n'
import { en } from '../i18n/en'
import { es } from '../i18n/es'
import { fr } from '../i18n/fr'

/** Every key path of a dictionary, with the length of each list, so a missing entry or list item shows up by name. */
function shape(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) return [`${path}[${value.length}]`, ...value.flatMap((item, index) => shape(item, `${path}[${index}]`))]
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([key, item]) => shape(item, path ? `${path}.${key}` : key))
  return [`${path}:${typeof value}`]
}

describe('interface languages', () => {
  afterEach(() => { setLocale('en'); vi.unstubAllGlobals() })

  it('fills in every text of English in French and Spanish', () => {
    expect(shape(fr)).toEqual(shape(en))
    expect(shape(es)).toEqual(shape(en))
  })

  it('starts from the saved choice, else the first browser language it speaks, else English', () => {
    vi.stubGlobal('navigator', { languages: ['de-DE', 'es-MX', 'fr-FR'], language: 'de-DE' })
    expect(detectLocale()).toBe('es')
    localStorage.setItem('agentrag:locale', 'fr')
    expect(detectLocale()).toBe('fr')
    localStorage.setItem('agentrag:locale', 'it')
    vi.stubGlobal('navigator', { languages: ['it-IT'], language: 'it-IT' })
    expect(detectLocale()).toBe('en')
  })

  it('switches the sign-in page to French and remembers the choice', async () => {
    render(<Login />)
    expect(screen.getByRole('heading', { name: 'Sign in or create your account' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('combobox', { name: 'Language' }))
    await userEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Français' }))

    expect(screen.getByRole('heading', { name: 'Connectez-vous ou créez votre compte' })).toBeInTheDocument()
    expect(screen.getByLabelText('Adresse e-mail')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Recevoir un lien de connexion' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Langue' })).toHaveTextContent('Français')
    expect(document.documentElement.lang).toBe('fr')
    expect(document.title).toBe(fr.app.documentTitle)
    expect(localStorage.getItem('agentrag:locale')).toBe('fr')
    expect(getLocale()).toBe('fr')
  })

  it('translates messages built outside components', () => {
    setLocale('es')
    expect(errorMessage(new TypeError('fetch failed'))).toBe(es.errors.network)
    expect(formatDuration(90)).toBe('2 min')
    expect(wikiStageCount({ stage: 'writing', completed: 2, total: 5 })).toBe('2 de 5 páginas redactadas')
    expect(edgeSentence('implements', 'A', 'B')).toBe('A implementa B')
    setLocale('fr')
    expect(formatDuration(30)).toBe('30 s')
    expect(wikiStageCount({ stage: 'extracting', completed: 1, total: 1 })).toBe('1 sur 1 source lue')
  })
})
