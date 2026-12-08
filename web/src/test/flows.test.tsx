import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Login } from '../features/auth/Login'
import { Chat } from '../features/chat/Chat'
import { Workspace } from '../features/workspace/Workspace'

const document = { id: 1, title: 'Product guide', chunks: 3, createdUtc: '2026-11-02T10:00:00Z' }
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })
const library = (documents: typeof document[]) => json({ folders: [], documents, revision: documents.map(d => d.id).join(',') || 'empty' })
const answer = (text: string) => new Response(JSON.stringify({ type: 'delta', text }) + '\n' + JSON.stringify({ type: 'completed' }) + '\n', { headers: { 'Content-Type': 'application/x-ndjson' } })

describe('Research workflows', () => {
  it('sends a sign-in link without any password, then offers to send another one after a minute', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      const fetch = vi.fn().mockImplementation(() => Promise.resolve(new Response(null, { status: 202 })))
      vi.stubGlobal('fetch', fetch)
      render(<Login />)
      expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
      await user.type(screen.getByLabelText('Email address'), ' reader@example.com ')
      await user.click(screen.getByRole('button', { name: 'Send me a sign-in link' }))

      expect(await screen.findByRole('heading', { name: 'Check your inbox' })).toBeInTheDocument()
      expect(screen.getByText(/on its way to reader@example\.com/)).toBeInTheDocument()
      expect(fetch.mock.calls[0][0]).toBe('/api/auth/email-link')
      expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ email: 'reader@example.com' })
      const resend = screen.getByRole('button', { name: 'Send a new link (60 s)' })
      expect(resend).toBeDisabled()

      for (let second = 0; second < 60; second++) await act(async () => { vi.advanceTimersByTime(1000) })
      await user.click(screen.getByRole('button', { name: 'Send a new link' }))
      expect(await screen.findByText('A new link is on its way.')).toBeInTheDocument()
      expect(fetch).toHaveBeenCalledTimes(2)

      await user.click(screen.getByRole('button', { name: 'Use another address' }))
      expect(screen.getByLabelText('Email address')).toHaveValue('reader@example.com')
    } finally { vi.useRealTimers() }
  })

  it('keeps the sign-in form usable after a server validation error', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ detail: 'Enter a valid e-mail address.' }, 400)))
    render(<Login />)
    await user.type(screen.getByLabelText('Email address'), 'reader@example.com')
    await user.click(screen.getByRole('button', { name: 'Send me a sign-in link' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a valid e-mail address.')
    expect(screen.getByRole('button', { name: 'Send me a sign-in link' })).toBeEnabled()
  })

  it('explains a rate limit instead of a generic error', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 429 })))
    render(<Login />)
    await user.type(screen.getByLabelText('Email address'), 'reader@example.com')
    await user.click(screen.getByRole('button', { name: 'Send me a sign-in link' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests. Please wait a minute before trying again.')
  })

  it('retries a failed chat without duplicating the user question and renders cited Markdown', async () => {
    const user = userEvent.setup()
    const fetch = vi.fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(answer('**Start here.** See [Product guide].'))
    vi.stubGlobal('fetch', fetch)
    render(<Chat documentCount={1} documentsReady onAdd={vi.fn()} />)
    await user.type(screen.getByRole('textbox', { name: 'Ask a question about your documents' }), 'Where do I start?')
    await user.click(screen.getByRole('button', { name: 'Send question' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to reach the server')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByLabelText('Terrier answer')).toHaveTextContent('Start here. See [Product guide].')
    expect(screen.getAllByLabelText('Your question')).toHaveLength(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('renders partial chat text immediately, then combines Markdown fragments into one answer', async () => {
    const user = userEvent.setup()
    let stream!: ReadableStreamDefaultController<Uint8Array>
    const encoder = new TextEncoder()
    const body = new ReadableStream<Uint8Array>({ start(controller) { stream = controller } })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { headers: { 'Content-Type': 'application/x-ndjson' } })))
    render(<Chat documentCount={1} documentsReady onAdd={vi.fn()} />)
    await user.type(screen.getByRole('textbox', { name: 'Ask a question about your documents' }), 'Summarize')
    await user.click(screen.getByRole('button', { name: 'Send question' }))
    expect(screen.getByRole('status')).toHaveTextContent('Searching')
    await act(async () => stream.enqueue(encoder.encode(JSON.stringify({ type: 'delta', text: '**Start' }) + '\n')))
    expect(screen.getByLabelText('Terrier answer')).toHaveTextContent('Start')
    expect(screen.getByRole('status')).toHaveTextContent('Writing')
    expect(screen.getByRole('button', { name: 'Send question' })).toBeDisabled()
    await act(async () => stream.enqueue(encoder.encode(JSON.stringify({ type: 'delta', text: ' here.** See [Guide].' }) + '\n')))
    const reply = screen.getByLabelText('Terrier answer')
    expect(reply).toHaveTextContent('Start here. See [Guide].')
    expect(reply.querySelector('strong')).toHaveTextContent('Start here.')
    await act(async () => stream.enqueue(encoder.encode(JSON.stringify({ type: 'completed' }) + '\n')))
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument())
    expect(screen.getAllByLabelText('Terrier answer')).toHaveLength(1)
    expect(screen.getByRole('textbox', { name: 'Ask a question about your documents' })).toBeEnabled()
  })

  it('sends completed conversation history and excludes partial replies and duplicate questions on retry', async () => {
    const user = userEvent.setup()
    const fetch = vi.fn()
      .mockResolvedValueOnce(answer('Enchanté, Mathieu !'))
      .mockResolvedValueOnce(new Response('{"type":"delta","text":"Unfinished reply"}\n', { headers: { 'Content-Type': 'application/x-ndjson' } }))
      .mockResolvedValueOnce(answer('Tu t’appelles Mathieu.'))
      .mockResolvedValueOnce(answer('Oui, Mathieu.'))
    vi.stubGlobal('fetch', fetch)
    render(<Chat documentCount={1} documentsReady onAdd={vi.fn()} />)
    const input = screen.getByRole('textbox', { name: 'Ask a question about your documents' })
    const send = screen.getByRole('button', { name: 'Send question' })
    await user.type(input, 'Je m’appelle Mathieu.')
    await user.click(send)
    await waitFor(() => expect(input).toBeEnabled())
    expect(JSON.parse(fetch.mock.calls[0][1].body).history).toEqual([])
    await user.type(input, 'Comment je m’appelle ?')
    await user.click(send)
    await screen.findByRole('alert')
    const history = [
      { role: 'user', content: 'Je m’appelle Mathieu.' },
      { role: 'assistant', content: 'Enchanté, Mathieu !' },
    ]
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ message: 'Comment je m’appelle ?', history })
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(input).toBeEnabled())
    expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ message: 'Comment je m’appelle ?', history })
    await user.type(input, 'Tu te souviens ?')
    await user.click(send)
    await waitFor(() => expect(input).toBeEnabled())
    expect(JSON.parse(fetch.mock.calls[3][1].body).history).toEqual([
      ...history,
      { role: 'user', content: 'Comment je m’appelle ?' },
      { role: 'assistant', content: 'Tu t’appelles Mathieu.' },
    ])
  })

  it('marks interrupted answers as incomplete and replaces them when retrying without duplicating the question', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ type: 'delta', text: 'Partial answer' }) + '\n', { headers: { 'Content-Type': 'application/x-ndjson' } }))
      .mockResolvedValueOnce(answer('Complete answer [Guide]')))
    render(<Chat documentCount={1} documentsReady onAdd={vi.fn()} />)
    await user.type(screen.getByRole('textbox', { name: 'Ask a question about your documents' }), 'Summarize')
    await user.click(screen.getByRole('button', { name: 'Send question' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('before the answer was complete')
    expect(screen.getByLabelText('Terrier answer')).toHaveTextContent('Partial answer')
    expect(screen.getByText('Incomplete response')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.getByLabelText('Terrier answer')).toHaveTextContent('Complete answer [Guide]'))
    expect(screen.getAllByLabelText('Your question')).toHaveLength(1)
    expect(screen.getAllByLabelText('Terrier answer')).toHaveLength(1)
    expect(screen.queryByText('Incomplete response')).not.toBeInTheDocument()
  })

  it('disables research when the knowledge base cannot load and allows a refresh', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce(library([document])))
    render(<Workspace onLogout={vi.fn()} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to reach the server')
    expect(screen.getByRole('textbox', { name: 'Ask a question about your documents' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Refresh library' }))
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Ask a question about your documents' })).toBeEnabled())
  })
})

