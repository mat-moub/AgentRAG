import { messages } from '../i18n'
import { announceAccessChange, request, streamEvents } from './client'

/**
 * `indexingStatus` is `pending` while the server embeds the passages in the background: `indexedChunks` of `chunks` are
 * already found by meaning, all of them by their words. `failed` waits for `retryIndexing`.
 * Before that, `reading` means that OCR reads scanned pages, `ocrPagesRead` of `ocrPages`: the document has no passage yet.
 */
export interface Doc {
  id: number; title: string; createdUtc: string; chunks: number; folderId?: number | null; canWrite?: boolean; addedBy?: string | null; indexed?: boolean
  indexingStatus?: 'ready' | 'reading' | 'pending' | 'failed'; indexedChunks?: number; indexingError?: string | null
  ocrPages?: number; ocrPagesRead?: number; unreadablePages?: number[] | null; doubtfulPages?: number[] | null
}
/** Share of a document's passages already found by meaning, from 0 to 100. */
export const indexingPercent = (document: Doc) => document.chunks > 0 ? Math.min(100, Math.floor(100 * (document.indexedChunks ?? 0) / document.chunks)) : 0
/** "Reading… 3 / 24 pages", "Indexing… 42%" or "Indexing failed" while a document is not fully searchable by meaning; undefined once it is. */
export const indexingLabel = (document: Doc) => document.indexingStatus === 'reading' ? messages().sources.reading(document.ocrPagesRead ?? 0, document.ocrPages ?? 0)
  : document.indexingStatus === 'pending' ? messages().sources.indexing(indexingPercent(document))
  : document.indexingStatus === 'failed' ? failedReading(document) ? messages().sources.readingFailed : messages().sources.indexingFailed : undefined
/** True when a failed document has no text yet: its scanned pages could not be read. */
export const failedReading = (document: Doc) => document.indexingStatus === 'failed' && document.chunks === 0 && (document.ocrPages ?? 0) > 0
/** True while the server still works on the document in the background. */
export const inProgress = (document: Doc) => document.indexingStatus === 'reading' || document.indexingStatus === 'pending'
export const retryIndexing = (id: number) => request<Doc>(`/api/documents/${id}/index`, { method: 'POST' })
type DocumentContentEvent =
  | { type: 'started'; id: number; title: string; chunks: number; indexed?: boolean; lines?: boolean | null }
  | { type: 'text'; text: string }
  | { type: 'error'; error: string; accessChanged?: boolean }
  | { type: 'heartbeat' | 'completed' }

export interface DocumentContentHandlers { onStart?: (info: { title: string; chunks: number; indexed: boolean; lines: boolean }) => void; onText: (text: string) => void }

/** Streams a document's text page by page so large documents render progressively. */
export async function streamDocumentContent(id: number, handlers: DocumentContentHandlers, signal?: AbortSignal): Promise<void> {
  for await (const event of streamEvents<DocumentContentEvent>(`/api/documents/${id}/content`, undefined, signal, 'GET')) {
    if (event.type === 'started') handlers.onStart?.({ title: event.title, chunks: event.chunks, indexed: event.indexed !== false, lines: event.lines === true })
    if (event.type === 'text') handlers.onText(event.text)
    if (event.type === 'error') {
      if (event.accessChanged) announceAccessChange()
      throw new Error(event.error)
    }
    if (event.type === 'completed') return
  }
  throw new Error(messages().errors.documentStreamEnded)
}

export interface IngestionProgress {
  stage: 'chunking' | 'embedding' | 'rateLimited' | 'saving'
  completedChunks: number
  totalChunks: number
  retryAt?: string | null
  retryAttempt?: number
}

type IngestionEvent =
  | { type: 'progress'; progress: IngestionProgress }
  | { type: 'completed'; document: Doc }
  | { type: 'error'; error: string; accessChanged?: boolean }
  | { type: 'heartbeat' }

/** `index` false keeps the document for reading only; `ocr` false leaves scanned pages unread. */
export interface AddOptions { index?: boolean; ocr?: boolean }

export async function addDoc(title: string, content: string | File, onProgress?: (progress: IngestionProgress) => void, signal?: AbortSignal, folderId?: number | null, { index = true, ocr = true }: AddOptions = {}): Promise<Doc> {
  const isFile = content instanceof File
  const body = isFile ? new FormData() : { title, content, folderId, index }
  if (body instanceof FormData) {
    body.append('title', title)
    body.append('file', content as File)
    if (folderId != null) body.append('folderId', String(folderId))
    body.append('index', String(index))
    body.append('ocr', String(ocr))
  }
  for await (const event of streamEvents<IngestionEvent>(isFile ? '/api/documents/upload' : '/api/documents/ingest', body, signal)) {
    if (event.type === 'progress') onProgress?.(event.progress)
    if (event.type === 'error') {
      if (event.accessChanged) announceAccessChange()
      throw new Error(event.error)
    }
    if (event.type === 'completed') return event.document
  }
  throw new Error(messages().errors.ingestStreamEnded)
}
export const deleteDoc = (id: number) => request<void>(`/api/documents/${id}`, { method: 'DELETE' })

/** `firstLine`: one-based line where the passage starts, for files split on line ends; absent otherwise. */
export interface Passage { id: number; documentId: number; title: string; index: number; content: string; x: number; y: number; score: number | null; exact: boolean; firstLine?: number | null }
export const explorePassages = (query: string, documentId?: number, signal?: AbortSignal, folderId?: number) =>
  request<{ total: number; passages: Passage[] }>('/api/explore', { method: 'POST', body: JSON.stringify({ query, documentId, folderId }), signal })
