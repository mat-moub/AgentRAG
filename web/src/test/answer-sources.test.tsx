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

  it('shows numbered chips in the answer and the cited passages below it, folded to one row each', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(stream(
      { type: 'started' }, { type: 'delta', text: answer },
      { type: 'sources', sources: sources.passages, citations: sources.citations }, { type: 'completed' },
    )))
    render(<Chat documentCount={1} documentsReady onAdd={vi.fn()} />)
    await user.type(screen.getByRole('textbox', { name: 'Ask a question about your documents' }), 'How many remote days?')
    await user.click(screen.getByRole('button', { name: 'Send question' }))

    const reply = await screen.findByLabelText('Terrier answer')
    expect(reply).not.toHaveTextContent('[Employee handbook.pdf · passage 3]')
    const chips = within(reply).getAllByRole('button', { name: /^Source \d: .*Show the passage$/ })
    expect(chips.map(chip => chip.textContent)).toEqual(['1', '1', '2'])
    expect(chips[0]).toHaveAccessibleName('Source 1: Employee handbook.pdf, passage 3. Show the passage')

    const cited = within(reply).getByRole('region', { name: 'Sources of this answer' })
    expect(within(cited).getByText('Employee handbook.pdf')).toBeInTheDocument()
    expect(within(cited).getByText('hr-portal · src/RemoteWorkPolicy.ts')).toBeInTheDocument()
    // Each passage is one folded row: its number, its passage or line range and a one-line excerpt.
    const prose = within(cited).getByRole('button', { name: 'Source 1: Passage 3' })
    const code = within(cited).getByRole('button', { name: 'Source 2: Lines 40–42' })
    expect(prose).toHaveAttribute('aria-expanded', 'false')
    expect(code).toHaveAttribute('aria-expanded', 'false')
    expect(prose).toHaveTextContent(handbook)
    expect(code).toHaveTextContent('export const maxRemoteDaysPerWeek = 3')
    expect(document.getElementById(prose.getAttribute('aria-controls')!)).not.toBeInTheDocument()
    expect(within(cited).queryByText('canWorkRemotely', { exact: false })).not.toBeInTheDocument()

    // Its row opens the passage on its whole text, and folds it again.
    await user.click(prose)
    expect(prose).toHaveAttribute('aria-expanded', 'true')
    expect(document.getElementById(prose.getAttribute('aria-controls')!)).toHaveTextContent(handbook)
    await user.click(prose)
    expect(prose).toHaveAttribute('aria-expanded', 'false')

    // A chip opens its passage, here the code with its numbered lines, and moves the focus to its row.
    const codeChip = () => within(reply).getByRole('button', { name: /^Source 2: .*Show the passage$/ })
    await user.click(codeChip())
    expect(code).toHaveAttribute('aria-expanded', 'true')
    expect(code).toHaveFocus()
    expect(within(cited).getByText('export const maxRemoteDaysPerWeek = 3', { selector: 'pre span' })).toHaveTextContent(/^40export const maxRemoteDaysPerWeek = 3$/)
    expect(within(cited).getByText('export function canWorkRemotely() {')).toBeInTheDocument()
    // A second click on a chip keeps its passage open.
    await user.click(codeChip())
    expect(code).toHaveAttribute('aria-expanded', 'true')
  })

  it('keeps the answer as written when nothing it cites could be shown', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(stream({ type: 'delta', text: 'See [Guide · passage 1].' }, { type: 'completed' })))
    render(<Chat documentCount={1} documentsReady onAdd={vi.fn()} />)
    await user.type(screen.getByRole('textbox', { name: 'Ask a question about your documents' }), 'Question')
    await user.click(screen.getByRole('button', { name: 'Send question' }))

    const reply = await screen.findByLabelText('Terrier answer')
    expect(reply).toHaveTextContent('See [Guide · passage 1].')
    expect(within(reply).queryByRole('region', { name: 'Sources of this answer' })).not.toBeInTheDocument()
  })

  it('warns about a cited passage from a scan that is hard to read', async () => {
    const user = userEvent.setup()
    const passage = { number: 1, documentId: 4, documentTitle: 'Contract', passageNumber: 18, content: 'Extension 6152', page: 7, doubtful: true }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(stream({ type: 'delta', text: 'See [Contract · passage 18].' },
      { type: 'sources', sources: [passage], citations: [{ text: '[Contract · passage 18]', sources: [1] }] }, { type: 'completed' })))
    render(<Chat documentCount={1} documentsReady onAdd={vi.fn()} />)
    await user.type(screen.getByRole('textbox', { name: 'Ask a question about your documents' }), 'Question')
    await user.click(screen.getByRole('button', { name: 'Send question' }))

    await user.click(await screen.findByRole('button', { name: 'Source 1: Page 7 · Passage 18 · to check' }))
    expect(screen.getByText(/^This scan is hard to read/)).toBeInTheDocument()
  })
})
