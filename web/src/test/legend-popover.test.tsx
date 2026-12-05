import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { LegendPopover } from '../components/LegendPopover'

describe('Legend popover', () => {
  it('shows its legend on hover or focus (CSS), keeps it open once clicked, and closes it on a second click or Escape', async () => {
    const user = userEvent.setup()
    render(<LegendPopover label="Legend" title="Legend and filters" marked><button type="button">Feature</button></LegendPopover>)

    const button = screen.getByRole('button', { name: 'Legend' })
    const panel = screen.getByRole('region', { name: 'Legend and filters' })
    expect(button).toHaveAttribute('aria-controls', panel.id)
    // Hidden at rest, shown while the button or the panel is hovered or holds the focus.
    expect(panel).toHaveClass('hidden', 'group-hover/legend:block', 'group-focus-within/legend:block')

    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(panel).not.toHaveClass('hidden')
    // A control inside the panel stays usable.
    expect(screen.getByRole('button', { name: 'Feature' })).toBeInTheDocument()

    await user.click(button)
    expect(panel).toHaveClass('hidden')
    await user.click(button)
    await user.keyboard('{Escape}')
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(panel).toHaveClass('hidden')
  })
})
