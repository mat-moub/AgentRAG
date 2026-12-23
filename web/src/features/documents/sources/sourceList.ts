import type { Doc } from '../../../api'
import { formatNumber, messages } from '../../../i18n'
import type { LibraryState } from '../useLibrary'

const maxFileBytes = 10 * 1024 * 1024
const accepted = /\.(pdf|txt|md|csv)$/i
const images = /\.(jpe?g|png)$/i

/** A file or a pasted text in the list. `documentId` is set once the server saved it; its indexing is then read from the library. */
export type Source = {
  key: string
  name: string
  title: string
  content: File | string
  state: 'invalid' | 'queued' | 'sending' | 'failed' | 'added'
  error?: string
  documentId?: number
}

let nextKey = 0

/** `readsImages`: the server can read scanned pages and pictures. */
export function fileSource(file: File, readsImages: boolean): Source {
  const valid = (accepted.test(file.name) || (readsImages && images.test(file.name))) && file.size > 0 && file.size <= maxFileBytes
  const { documents } = messages()
  return {
    key: `source-${nextKey++}`, name: file.name, title: file.name.replace(/\.[^.]+$/, ''), content: file,
    state: valid ? 'queued' : 'invalid', error: valid ? undefined : readsImages ? documents.invalidFileOrImage : documents.invalidFile,
  }
}

export const textSource = (title: string, content: string): Source => ({ key: `source-${nextKey++}`, name: title, title, content, state: 'queued' })

/** "12 characters", "340 KB" or "1.5 MB". */
export function sourceSize(source: Source) {
  const { documents, sources } = messages()
  if (typeof source.content === 'string') return sources.characters(formatNumber(source.content.length))
  const bytes = source.content.size
  return bytes < 1024 * 1024 ? documents.kilobytes(Math.max(1, Math.round(bytes / 1024)))
    : documents.megabytes(formatNumber(bytes / (1024 * 1024), { minimumFractionDigits: 1, maximumFractionDigits: 1 }))
}

/** The document a source became, as the library holds it now. */
export const documentOf = (source: Source, library: LibraryState): Doc | undefined =>
  source.documentId === undefined ? undefined : library.documents.find(d => d.id === source.documentId)
