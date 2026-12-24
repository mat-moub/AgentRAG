import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ActionsPanel } from '../components/ActionsPanel'

describe('actions panel', () => {
  const anchor = document.createElement('button')
  afterEach(() => anchor.remove())
  const show = (wide: boolean, placement?: 'beside' | 'below') => {
    document.body.append(anchor)
    vi.stubGlobal('matchMedia', () => ({ matches: wide }))
    vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(new DOMRect(400, 20, 44, 44))
    const run = vi.fn()
    render(<ActionsPanel title="Orders" anchor={anchor} placement={placement} onClose={() => {}} groups={[[
      { key: 'a', icon: null, label: 'Check', onClick: run }, { key: 'b', icon: null, label: 'Rebuild', onClick: run, disabled: true },
    ]]} />)
    return { panel: screen.getByRole('dialog', { name: 'Orders' }), run }
  }

  it.each([[undefined, '448px', '20px'], ['below' as const, '444px', '68px']])('stands %s its button on large screens', (placement, left, top) => {
    const { panel } = show(true, placement)
    expect(panel).toHaveStyle({ left, top })
  })

  it.each([true, false])('runs an action but not a disabled one, as a menu (%s) or a sheet', async wide => {
    const { run } = show(wide)
    await userEvent.click(screen.getByRole('button', { name: 'Rebuild' }))
    expect(run).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Check' }))
    expect(run).toHaveBeenCalledOnce()
  })
})
