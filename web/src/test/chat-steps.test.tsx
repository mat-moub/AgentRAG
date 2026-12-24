import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { chat } from '../api'
import type { ChatStep } from '../api'
import { Chat } from '../features/chat/Chat'
import { mergeStep } from '../features/chat/steps'

const headers = { 'Content-Type': 'application/x-ndjson' }
const line = (event: object) => new TextEncoder().encode(JSON.stringify(event) + '\n')

/** A chat stream the test writes to event by event, to see the conversation between two events. */
function liveStream() {
  let controller!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({ start: c => { controller = c } })
  return { response: new Response(body, { headers }), send: (event: object) => controller.enqueue(line(event)), close: () => controller.close() }
}

const grep: ChatStep = { id: 'a', tool: 'grep_passages', status: 'running', query: 'LMNP' }
const read: ChatStep = { id: 'b', tool: 'read_passages', status: 'running', from: 11, to: 13 }

describe('Research steps of an answer', () => {
  it('replaces a running step with its outcome and keeps the order of the calls', () => {
    const steps = mergeStep(mergeStep(mergeStep(undefined, grep), read), { ...grep, status: 'done', results: 4 })
    expect(steps.map(step => [step.id, step.status])).toEqual([['a', 'done'], ['b', 'running']])
  })

  it('hands each step to the caller', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      [{ type: 'step', step: grep }, { type: 'delta', text: 'Answer' }, { type: 'completed' }].map(e => JSON.stringify(e)).join('\n') + '\n', { headers })))
    const onStep = vi.fn()
    await chat('Question', vi.fn(), { onStep })
    expect(onStep).toHaveBeenCalledWith(grep)
  })

  it('lists the searches and readings live, then folds them once the answer is written, and reopens them', async () => {
    const user = userEvent.setup()
    const stream = liveStream()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(stream.response))
    render(<Chat documentCount={1} documentsReady onAdd={vi.fn()} />)
    await user.type(screen.getByRole('textbox', { name: 'Ask a question about your documents' }), 'Comment est calculé l’amortissement ?')
    await user.click(screen.getByRole('button', { name: 'Send question' }))

    stream.send({ type: 'started' })
    stream.send({ type: 'step', step: grep })
    const steps = await screen.findByRole('list', { name: 'Research steps' })
    expect(within(steps).getByRole('listitem')).toHaveTextContent('Exact search “LMNP”In progress')
    expect(screen.getByRole('status')).toHaveTextContent('Searching your documents…')

    stream.send({ type: 'step', step: { ...grep, status: 'done', results: 4 } })
    stream.send({ type: 'step', step: read })
    stream.send({ type: 'step', step: { ...read, status: 'done', document: 'scratch/legifrance-imposition-lmnp.txt', from: 11, to: 12 } })
    stream.send({ type: 'step', step: { id: 'c', tool: 'wiki_read_page', status: 'failed', page: 'lmnp' } })
    stream.send({ type: 'step', step: { id: 'd', tool: 'wiki_graph', status: 'done', page: 'Régime LMNP', results: 2 } })
    await vi.waitFor(() => expect(within(steps).getAllByRole('listitem')).toHaveLength(4))
    const items = within(steps).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('Exact search “LMNP” · 4 passagesDone')
    expect(items[1]).toHaveTextContent('Read scratch/legifrance-imposition-lmnp.txt · passages 11–12Done')
    expect(items[2]).toHaveTextContent('Graph page lmnpFailed')
    expect(items[3]).toHaveTextContent('Links around Régime LMNP · 2 linksDone')
    const toggle = screen.getByRole('button', { name: /Research steps/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(toggle).toHaveTextContent('4 steps')

    // As soon as the answer is being written, the steps fold to one line.
    stream.send({ type: 'delta', text: 'Le loueur déduit l’amortissement.' })
    await screen.findByText('Le loueur déduit l’amortissement.')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('list', { name: 'Research steps' })).not.toBeInTheDocument()
    stream.send({ type: 'completed' })
    stream.close()
    await vi.waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())

    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(within(screen.getByRole('list', { name: 'Research steps' })).getAllByRole('listitem')).toHaveLength(4)
  })
})
