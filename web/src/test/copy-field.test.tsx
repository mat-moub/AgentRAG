import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { CopyField } from '../components/CopyField'

describe('CopyField', () => {
  it('copies its value from the button inside the field, then says so', async () => {
    const user = userEvent.setup()
    render(<CopyField label="Command" value="claude mcp add agentrag" hint="Run it in a terminal." />)

    const field = screen.getByRole('textbox', { name: 'Command' })
    expect(field).toHaveValue('claude mcp add agentrag')
    expect(screen.getByRole('status')).toHaveTextContent('Run it in a terminal.')
    const write = vi.spyOn(navigator.clipboard, 'writeText')
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(write).toHaveBeenCalledWith('claude mcp add agentrag')
    expect(screen.getByRole('status')).toHaveTextContent('Copied')
  })

  it('falls back to copying the selected field where the clipboard API is refused, and says when even that fails', async () => {
    const user = userEvent.setup()
    render(<CopyField label="Address" value="https://example.test/mcp" />)
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'))
    const execCommand = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false)
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true })

    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(execCommand).toHaveBeenCalledWith('copy')
    expect(screen.getByRole('status')).toHaveTextContent('Copied')
    await user.click(screen.getByRole('button', { name: 'Copied' }))
    expect(screen.getByRole('status')).toHaveTextContent('Unable to copy. Select the text and copy it.')
  })
})
