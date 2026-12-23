import { messages } from '../i18n'
import { announceAccessChange, streamEvents } from './client'

type ChatEvent =
  | { type: 'delta'; text: string }
  | { type: 'error'; error: string; accessChanged?: boolean; code?: string | null }
  | { type: 'sources'; sources: CitedPassage[]; citations: CitationMark[] }
  | { type: 'step'; step: ChatStep }
  | { type: 'started' | 'heartbeat' | 'completed' }

/**
 * A tool call of the agent while it answers, sent when it starts ("running") and again under the same id with its
 * outcome. Only names, queries, titles and counts: never the text the tool returned.
 */
export interface ChatStep {
  id: string; tool: string; status: 'running' | 'done' | 'failed'
  query?: string | null; exhaustive?: boolean; document?: string | null; from?: number | null; to?: number | null
  page?: string | null; results?: number | null
}

export interface ChatMessage { role: 'user' | 'assistant'; content: string }

/**
 * A passage an answer cites, numbered in order of first citation. Code files carry their line range, and files of a
 * repository their repository and path; documents read by OCR carry the page,
 * and `doubtful` when OCR is unsure of the text.
 */
export interface CitedPassage {
  number: number; documentId: number; documentTitle: string; passageNumber: number; content: string
  firstLine?: number | null; lastLine?: number | null; repository?: string | null; path?: string | null; page?: number | null; doubtful?: boolean
}
/** A citation as the answer writes it ("[Guide · passage 3]") and the numbers of the passages it names. */
export interface CitationMark { text: string; sources: number[] }
export interface CitedSources { passages: CitedPassage[]; citations: CitationMark[] }

export interface ChatOptions {
  signal?: AbortSignal; history?: ChatMessage[]; folderId?: number; libraryRevision?: string
  /** Receives the passages the answer cites, once its text is complete. */
  onSources?: (sources: CitedSources) => void
  /** Receives each tool call of the agent as it starts, then again with its outcome. */
  onStep?: (step: ChatStep) => void
}

/** Streams an answer: its text as it is written, then the passages it cites once it is complete. */
export async function chat(message: string, onDelta: (text: string) => void,
  { signal, history = [], folderId, libraryRevision, onSources, onStep }: ChatOptions = {}): Promise<void> {
  for await (const event of streamEvents<ChatEvent>('/api/chat/stream', { message, history, folderId, libraryRevision }, signal)) {
    if (event.type === 'delta') onDelta(event.text)
    if (event.type === 'step') onStep?.(event.step)
    if (event.type === 'sources') onSources?.({ passages: event.sources, citations: event.citations })
    if (event.type === 'error') {
      if (event.accessChanged) announceAccessChange()
      throw Object.assign(new Error(event.error), { code: event.code ?? undefined })
    }
    if (event.type === 'completed') return
  }
  throw new Error(messages().errors.chatStreamEnded)
}
