import { useEffect, useRef, useState } from 'react'
import * as api from '../../../api'
import type { LibraryState } from '../useLibrary'
import type { Source } from './sourceList'

/** The list of sources to add, and their sending one after the other. */
export function useSourceQueue(library: LibraryState) {
  const [sources, setSources] = useState<Source[]>([])
  const [sending, setSending] = useState(false)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  // Leaving the page while a file is being sent would cancel it; once saved, indexing no longer needs the page.
  useEffect(() => {
    if (!sending) return
    const preventUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', preventUnload)
    return () => window.removeEventListener('beforeunload', preventUnload)
  }, [sending])

  const update = (key: string, change: Partial<Source>) => setSources(current => current.map(source => source.key === key ? { ...source, ...change } : source))

  async function send(folderId: number | null, options: api.AddOptions) {
    if (sending) return
    const batch = sources.filter(source => source.state === 'queued' && source.title.trim())
    if (!batch.length) return
    setSending(true)
    request.current = new AbortController()
    try {
      for (const source of batch) {
        if (request.current.signal.aborted) return
        update(source.key, { state: 'sending', error: undefined })
        try {
          const document = await library.add(source.title.trim(), source.content, undefined, request.current.signal, folderId, options)
          update(source.key, { state: 'added', documentId: document.id })
        } catch (failure) {
          if (request.current.signal.aborted) return
          // One file refused (too much text, unreadable PDF…) does not stop the others.
          update(source.key, { state: 'failed', error: api.errorMessage(failure) })
        }
      }
    } finally { setSending(false) }
  }

  /** Asks the server to read or index again a document it saved but could not finish. */
  function retryIndexing(source: Source, documentId: number) {
    update(source.key, { error: undefined })
    void library.retryIndexing(documentId).catch(failure => update(source.key, { error: api.errorMessage(failure) }))
  }

  return {
    sources, sending, update, send, retryIndexing,
    add: (added: Source[]) => setSources(current => [...current, ...added]),
    remove: (key: string) => setSources(current => current.filter(source => source.key !== key)),
    clearAdded: () => setSources(current => current.filter(source => source.state !== 'added')),
  }
}

export type SourceQueue = ReturnType<typeof useSourceQueue>
