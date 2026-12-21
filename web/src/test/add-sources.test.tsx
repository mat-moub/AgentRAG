import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { AddSources } from '../features/documents/AddSources'
import type { LibraryState } from '../features/documents/useLibrary'
import { Workspace } from '../features/workspace/Workspace'
import type { Doc, Folder, Library } from '../api'

const folder: Folder = { id: 2, name: 'Contracts', parentId: null, path: 'Contracts', role: 'owner', shareRootId: null, shareRootName: null, canWrite: true, canEdit: true, canManage: true, documentCount: 0, folderCount: 0 }
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })
const ndjson = (...events: unknown[]) => new Response(events.map(event => JSON.stringify(event)).join('\n') + '\n', { headers: { 'Content-Type': 'application/x-ndjson' } })
const file = (name: string, text = 'Text contents') => new File([text], name, { type: 'text/plain' })
const drop = (files: File[]) => fireEvent.drop(screen.getByText('Drag and drop PDF, Markdown, text or CSV files here'), { dataTransfer: { types: ['Files'], files } })

/** A server whose library grows with each upload; documents start pending, as the background indexing leaves them. */
function server(options: { fail?: string } = {}) {
  const library: Library = { folders: [folder], documents: [], revision: 'r' }
  const uploads: string[] = []
  let nextId = 20
  const fetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/api/library') return json(library)
    if (url === '/api/documents/upload' || url === '/api/documents/ingest') {
      const title = init?.body instanceof FormData ? String(init.body.get('title')) : JSON.parse(String(init?.body)).title
      uploads.push(title)
      if (title === options.fail) return ndjson({ type: 'error', error: 'The document contains too much text.' })
      const document: Doc = { id: nextId++, title, createdUtc: '', chunks: 10, folderId: 2, canWrite: true, indexingStatus: 'pending', indexedChunks: 0 }
      library.documents = [...library.documents, document]
      return ndjson({ type: 'progress', progress: { stage: 'saving', completedChunks: 10, totalChunks: 10 } }, { type: 'completed', document })
    }
    if (/^\/api\/documents\/\d+\/index$/.test(url)) {
      const id = Number(url.split('/')[3])
      library.documents = library.documents.map(d => d.id === id ? { ...d, indexingStatus: 'pending', indexingError: null } : d)
      return json(library.documents.find(d => d.id === id))
    }
    return json({}, 404)
  })
  vi.stubGlobal('fetch', fetch)
  return { library, uploads, fetch }
}

async function openPage(user: ReturnType<typeof userEvent.setup>) {
  render(<Workspace onLogout={vi.fn()} />)
  await user.click(await screen.findByRole('button', { name: 'Actions for Contracts' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add a document' }))
  return screen.getByRole('heading', { name: 'Add sources' })
}

describe('Add sources page', () => {
  it('opens as a page, not a dialog, with the folder as destination', async () => {
    const user = userEvent.setup()
    server()
    await openPage(user)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Destination')).toHaveTextContent('Contracts')
    expect(screen.getByRole('button', { name: 'Add sources', pressed: true })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('button', { name: 'Conversation', pressed: true })).toBeInTheDocument()
  })

  it('sends several dropped files one after the other and follows their background indexing', async () => {
    const user = userEvent.setup()
    const { library, uploads } = server()
    await openPage(user)
    drop([file('Guide.md'), file('archive.zip'), file('Prices.csv')])
    const list = screen.getByRole('list', { name: 'Sources to add' })
    expect(within(list).getAllByText('Ready to add')).toHaveLength(2)
    expect(within(list).getByText('Not added')).toBeInTheDocument()
    expect(within(list).getByText('Choose a non-empty PDF, TXT, Markdown or CSV file, up to 10 MB.')).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Title of Guide.md'))
    await user.type(screen.getByLabelText('Title of Guide.md'), 'User guide')

    await user.click(screen.getByRole('button', { name: 'Add 2 sources' }))

    await waitFor(() => expect(within(list).getAllByText('Indexing… 0%')).toHaveLength(2))
    expect(uploads).toEqual(['User guide', 'Prices'])
    expect(screen.getByText('Reading and indexing continue in the background: once a source shows Added, you can leave this page or close your browser.')).toBeInTheDocument()

    library.documents = library.documents.map(d => d.title === 'User guide' ? { ...d, indexedChunks: 4 } : { ...d, indexingStatus: 'ready', indexedChunks: 10 })
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    await waitFor(() => expect(within(list).getByText('Indexing… 40%')).toBeInTheDocument())
    expect(within(list).getByText('Added')).toBeInTheDocument()
  })

  it('keeps sending the other files when one is refused, and can retry it', async () => {
    const user = userEvent.setup()
    const { uploads } = server({ fail: 'Huge' })
    await openPage(user)
    drop([file('Huge.txt'), file('Small.txt')])
    await user.click(screen.getByRole('button', { name: 'Add 2 sources' }))
    const list = screen.getByRole('list', { name: 'Sources to add' })
    await waitFor(() => expect(within(list).getByText('Indexing… 0%')).toBeInTheDocument())
    expect(within(list).getByText('Not added')).toBeInTheDocument()
    expect(within(list).getByText('The document contains too much text.')).toBeInTheDocument()
    expect(uploads).toEqual(['Huge', 'Small'])

    await user.click(screen.getByRole('button', { name: 'Retry Huge.txt' }))
    expect(screen.getByRole('button', { name: 'Add 1 source' })).toBeEnabled()
  })

  it('adds pasted text to the list and sends it as text', async () => {
    const user = userEvent.setup()
    const { fetch } = server()
    await openPage(user)
    await user.click(screen.getByText('Paste text'))
    await user.type(screen.getByLabelText('Document title'), 'Meeting notes')
    await user.type(screen.getByLabelText('Content'), 'Decisions of the day.')
    await user.click(screen.getByRole('button', { name: 'Add to the list' }))
    expect(screen.getByLabelText('Title of Meeting notes')).toHaveValue('Meeting notes')
    expect(screen.getByLabelText('Content')).toHaveValue('')

    await user.click(screen.getByRole('button', { name: 'Add 1 source' }))

    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/documents/ingest', expect.anything()))
    const body = JSON.parse(fetch.mock.calls.find(call => call[0] === '/api/documents/ingest')![1].body)
    expect(body).toMatchObject({ title: 'Meeting notes', content: 'Decisions of the day.', folderId: 2, index: true })
  })

  it('reads scans when the server can, and follows the pages', async () => {
    const user = userEvent.setup()
    const add = vi.fn().mockResolvedValue({ id: 5, title: 'Contract', createdUtc: '', chunks: 0 })
    const document: Doc = { id: 5, title: 'Contract', createdUtc: '', chunks: 0, indexingStatus: 'reading', ocrPages: 24, ocrPagesRead: 8 }
    const page = (documents: Doc[]) => <AddSources library={{ folders: [folder], documents, ocr: true, add, retryIndexing: vi.fn() } as unknown as LibraryState} folderId={2} onFolderChange={vi.fn()} onBack={vi.fn()} onConnect={vi.fn()} onOpen={vi.fn()} />
    const { rerender } = render(page([]))
    fireEvent.drop(screen.getByText('Drag and drop PDF, image, Markdown, text or CSV files here'), { dataTransfer: { types: ['Files'], files: [file('Contract.jpg')] } })
    expect(screen.getByLabelText('Read scanned pages (OCR)')).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Add 1 source' }))
    expect(add).toHaveBeenCalledWith('Contract', expect.any(File), undefined, expect.any(AbortSignal), 2, { index: true, ocr: true })

    rerender(page([document]))
    expect(screen.getByRole('progressbar', { name: 'Reading… 8 / 24 pages' })).toHaveAttribute('aria-valuenow', '8')
    rerender(page([{ ...document, indexingStatus: 'failed', indexingError: 'The scanned pages could not be read.' }]))
    expect(screen.getByRole('button', { name: 'Retry reading' })).toBeInTheDocument()
    rerender(page([{ ...document, indexingStatus: 'ready', chunks: 40, ocrPagesRead: 24, unreadablePages: [5, 11], doubtfulPages: [7] }]))
    expect(screen.getByText('Added')).toBeInTheDocument()
    expect(screen.getByText('Scanned pages 5, 11 could not be read and were left out.')).toBeInTheDocument()
    expect(screen.getByText(/^Scanned page 7 is hard to read/)).toBeInTheDocument()
  })

  it('hides OCR and refuses images when the server has no OCR model', () => {
    const state = { folders: [folder], documents: [], add: vi.fn(), retryIndexing: vi.fn() } as unknown as LibraryState
    render(<AddSources library={state} folderId={2} onFolderChange={vi.fn()} onBack={vi.fn()} onConnect={vi.fn()} onOpen={vi.fn()} />)
    drop([file('Contract.jpg')])
    expect(screen.queryByLabelText('Read scanned pages (OCR)')).not.toBeInTheDocument()
    expect(screen.getByText('Not added')).toBeInTheDocument()
  })

  it('retries a failed indexing from the document menu', async () => {
    const user = userEvent.setup()
    const { library, fetch } = server()
    library.documents = [{ id: 7, title: 'Policy', createdUtc: '', chunks: 10, folderId: 2, canWrite: true, indexingStatus: 'failed', indexedChunks: 6, indexingError: 'Indexing failed. Retry to make it searchable by meaning.' }]
    render(<Workspace onLogout={vi.fn()} />)
    await user.click(await screen.findByRole('button', { name: 'Contracts' }))
    expect(screen.getByRole('img', { name: 'Indexing failed' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Actions for Policy' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/6 \/ 10 passages searchable by meaning/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Retry indexing' }))
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/documents/7/index', expect.objectContaining({ method: 'POST' })))
    await waitFor(() => expect(screen.getByRole('img', { name: 'Indexing… 60%' })).toBeInTheDocument())
  })

  it('blocks leaving the page only while a file is being sent', async () => {
    const user = userEvent.setup()
    let finish!: (document: Doc) => void
    const add = vi.fn(() => new Promise<Doc>(resolve => { finish = resolve }))
    const state = { folders: [folder], documents: [], add, retryIndexing: vi.fn() } as unknown as LibraryState
    render(<AddSources library={state} folderId={2} onFolderChange={vi.fn()} onBack={vi.fn()} onConnect={vi.fn()} onOpen={vi.fn()} />)
    drop([file('Guide.txt')])
    await user.click(screen.getByRole('button', { name: 'Add 1 source' }))
    const whileSending = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(whileSending)
    expect(whileSending.defaultPrevented).toBe(true)
    expect(add).toHaveBeenCalledWith('Guide', expect.any(File), undefined, expect.any(AbortSignal), 2, { index: true, ocr: false })

    await act(async () => finish({ id: 1, title: 'Guide', createdUtc: '', chunks: 1, indexingStatus: 'pending' }))
    const afterSending = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(afterSending)
    expect(afterSending.defaultPrevented).toBe(false)
  })

  it('requires a new destination when write access disappears', async () => {
    const user = userEvent.setup()
    const state = { folders: [folder], documents: [], add: vi.fn(), retryIndexing: vi.fn() } as unknown as LibraryState
    const onFolderChange = vi.fn()
    const page = (folders: Folder[]) => <AddSources library={{ ...state, folders }} folderId={2} onFolderChange={onFolderChange} onBack={vi.fn()} onConnect={vi.fn()} onOpen={vi.fn()} />
    const { rerender } = render(page([folder]))
    drop([file('Draft.txt')])
    expect(screen.getByRole('button', { name: 'Add 1 source' })).toBeEnabled()
    rerender(page([]))
    expect(screen.getByRole('button', { name: 'Add 1 source' })).toBeDisabled()
    expect(screen.getByText('Your access changed. Choose a new destination to continue.')).toBeVisible()
    await user.click(screen.getByLabelText('Destination'))
    await user.click(screen.getByRole('option', { name: 'Unfiled documents' }))
    expect(onFolderChange).toHaveBeenCalledWith(null)
  })

  it('links a code repository from the page', async () => {
    const user = userEvent.setup()
    const onConnect = vi.fn()
    const state = { folders: [folder], documents: [], add: vi.fn(), retryIndexing: vi.fn() } as unknown as LibraryState
    render(<AddSources library={state} folderId={2} onFolderChange={vi.fn()} onBack={vi.fn()} onConnect={onConnect} onOpen={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Link a repository' }))
    expect(onConnect).toHaveBeenCalledWith(2)
  })
})
