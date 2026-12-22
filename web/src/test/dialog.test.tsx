import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Dialog } from '../components/ui'

const grabber = () => screen.getByRole('dialog').querySelector('header > [aria-hidden]')!
function pull(distance: number) {
  fireEvent(grabber(), new MouseEvent('pointerdown', { bubbles: true, clientY: 100 }))
  fireEvent(grabber(), new MouseEvent('pointermove', { bubbles: true, clientY: 100 + distance }))
  fireEvent(grabber(), new MouseEvent('pointerup', { bubbles: true, clientY: 100 + distance }))
}

describe('Dialog sheet', () => {
  it('closes when pulled far enough and springs back otherwise', () => {
    const closed = vi.fn()
    render(<Dialog title="Share" onClose={closed}>Content</Dialog>)
    pull(40)
    expect(closed).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog').style.translate).toBe('')
    pull(200)
    expect(closed).toHaveBeenCalledOnce()
  })

  it('cannot be pulled away while it is busy', () => {
    const closed = vi.fn()
    render(<Dialog title="Share" dismissible={false} onClose={closed}>Content</Dialog>)
    pull(200)
    expect(closed).not.toHaveBeenCalled()
  })
})
