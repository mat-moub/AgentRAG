import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Workspace } from '../features/workspace/Workspace'
import { setLocale } from '../i18n'

function stubLibrary() {
  vi.stubGlobal('fetch', vi.fn().mockImplementation((url: string) => Promise.resolve(url === '/api/library'
    ? new Response(JSON.stringify({ folders: [], documents: [], revision: 'r1' }))
    : new Response(null, { status: 204 }))))
}

describe('workspace options menu', () => {
  afterEach(() => setLocale('en'))

  it('groups the language, help and sign-out behind the gear button', async () => {
    stubLibrary()
    const onLogout = vi.fn()
    render(<Workspace onLogout={onLogout} />)
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument()

    const gear = screen.getByRole('button', { name: 'Options' })
    await userEvent.click(gear)
    expect(gear).toHaveAttribute('aria-expanded', 'true')
    const panel = screen.getByRole('group', { name: 'Options' })

    await userEvent.click(within(panel).getByRole('combobox', { name: 'Language' }))
    await userEvent.click(screen.getByRole('option', { name: 'Español' }))
    expect(screen.getByRole('group', { name: 'Opciones' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Acerca de y ayuda' }))
    expect(screen.getByRole('dialog', { name: 'Acerca de y ayuda' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Opciones' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar el cuadro de diálogo' }))

    await userEvent.click(screen.getByRole('button', { name: 'Opciones' }))
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }))
    expect(onLogout).toHaveBeenCalledOnce()
  })

  it('closes on Escape and returns focus to the gear button', async () => {
    stubLibrary()
    render(<Workspace onLogout={vi.fn()} />)
    const gear = screen.getByRole('button', { name: 'Options' })
    await userEvent.click(gear)
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('group', { name: 'Options' })).not.toBeInTheDocument()
    expect(gear).toHaveFocus()
  })
})
