import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { chat } from '../api'
import type { CitedSources } from '../api'
import { Chat } from '../features/chat/Chat'
import { linkCitations } from '../features/chat/citations'

const headers = { 'Content-Type': 'application/x-ndjson' }
const stream = (...events: object[]) => new Response(events.map(event => JSON.stringify(event)).join('\n') + '\n', { headers })

const handbook = 'Remote work is open after the trial period, up to three days a week.'
const policy = 'export const maxRemoteDaysPerWeek = 3\n\nexport function canWorkRemotely() {\n'
const sources: CitedSources = {
  passages: [
    { number: 1, documentId: 4, documentTitle: 'Employee handbook.pdf', passageNumber: 3, content: handbook },
    { number: 2, documentId: 9, documentTitle: 'src/RemoteWorkPolicy.ts', passageNumber: 2, content: policy, firstLine: 40, lastLine: 42, repository: 'hr-portal', path: 'src/RemoteWorkPolicy.ts' },
  ],
  citations: [
    { text: '[Employee handbook.pdf · passage 3]', sources: [1] },
    { text: '[Employee handbook.pdf · passage 3; src/RemoteWorkPolicy.ts · passage 2]', sources: [1, 2] },
  ],
}
const answer = 'Up to three days [Employee handbook.pdf · passage 3], checked in code '
  + '[Employee handbook.pdf · passage 3; src/RemoteWorkPolicy.ts · passage 2].'

describe('Sources of an answer', () => {
  it('turns each citation into links to its numbered sources, the longest citation first', () => {
    expect(linkCitations(answer, sources)).toBe('Up to three days [1](#source-1), checked in code [1](#source-1)[2](#source-2).')
    expect(linkCitations(answer, undefined)).toBe(answer)
  })

  it('hands the cited passages to the caller once the answer is written', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(stream(
      { type: 'delta', text: answer }, { type: 'sources', sources: sources.passages, citations: sources.citations }, { type: 'completed' },
    )))
    const onSources = vi.fn()

    await chat('Question', vi.fn(), { onSources })

    expect(onSources).toHaveBeenCalledWith(sources)
  })

  it('shows numbered chips in the answer and the cited passages below it, code with its lines', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(stream(
      { type: 'started' }, { type: 'delta', text: answer },
      { type: 'sources', sources: sources.passages, citations: sources.citations }, { type: 'completed' },
    )))
    render(<Chat documentCount={1} documentsReady onAdd={vi.fn()} />)
    await user.type(screen.getByRole('textbox', { name: 'Ask a question about your documents' }), 'How many remote days?')
    await user.click(screen.getByRole('button', { name: 'Send question' }))

    const reply = await screen.findByLabelText('AgentRAG answer')
    expect(reply).not.toHaveTextContent('[Employee handbook.pdf · passage 3]')
    const chips = within(reply).getAllByRole('button', { name: /^Source \d/ })
    expect(chips.map(chip => chip.textContent)).toEqual(['1', '1', '2'])
    expect(chips[0]).toHaveAccessibleName('Source 1: Employee handbook.pdf, passage 3. Show the passage')

    const cited = within(reply).getByRole('region', { name: 'Sources of this answer' })
    expect(within(cited).getByText('Employee handbook.pdf')).toBeInTheDocument()
    expect(within(cited).getByText(handbook)).toBeInTheDocument()
    expect(within(cited).getByText('Passage 3')).toBeInTheDocument()
    // The code passage sits under its repository and path, with its line range and numbered lines.
    expect(within(cited).getByText('hr-portal · src/RemoteWorkPolicy.ts')).toBeInTheDocument()
    expect(within(cited).getByText('Lines 40–42')).toBeInTheDocument()
    expect(within(cited).getByText('export const maxRemoteDaysPerWeek = 3')).toHaveTextContent(/^40export const maxRemoteDaysPerWeek = 3$/)

    // A chip brings its passage into view and moves the focus to it.
    await user.click(chips[2])
    expect(within(cited).getByText('Lines 40–42').closest('[tabindex="-1"]')).toHaveFocus()
  })

  it('keeps the answer as written when nothing it cites could be shown', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(stream({ type: 'delta', text: 'See [Guide · passage 1].' }, { type: 'completed' })))
    render(<Chat documentCount={1} documentsReady onAdd={vi.fn()} />)
    await user.type(screen.getByRole('textbox', { name: 'Ask a question about your documents' }), 'Question')
    await user.click(screen.getByRole('button', { name: 'Send question' }))

    const reply = await screen.findByLabelText('AgentRAG answer')
    expect(reply).toHaveTextContent('See [Guide · passage 1].')
    expect(within(reply).queryByRole('region', { name: 'Sources of this answer' })).not.toBeInTheDocument()
  })
})
