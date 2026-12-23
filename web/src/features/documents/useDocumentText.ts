import { useEffect, useState } from 'react'
import { errorMessage, streamDocumentContent } from '../../api'
import type { Doc } from '../../api'

/** A streamed page of text; for a file read by lines, whole lines starting at line `firstLine`. */
export interface Page { text: string; firstLine: number }

/** The text of a document, page by page as the server streams it. */
export function useDocumentText(document: Doc) {
  const [segments, setSegments] = useState<Page[]>([])
  const [info, setInfo] = useState<{ title: string; chunks: number; indexed: boolean; lines: boolean } | null>(null)
  const [status, setStatus] = useState<'loading' | 'done' | 'error'>('loading')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  // The text appears once OCR has read every page: load again then.
  const reading = document.indexingStatus === 'reading'

  useEffect(() => {
    const controller = new AbortController()
    // A file read by lines is shown in whole lines: the end of a page that stops mid-line waits for the next page.
    let lines = false, tail = '', nextLine = 1
    const append = (text: string, firstLine: number) => setSegments(previous => [...previous, { text, firstLine }])
    const onText = (text: string) => {
      if (controller.signal.aborted || !text) return
      if (!lines) { append(text, 0); return }
      const pending = tail + text, cut = pending.lastIndexOf('\n') + 1
      tail = pending.slice(cut)
      if (cut === 0) return
      append(pending.slice(0, cut), nextLine)
      nextLine += pending.slice(0, cut).split('\n').length - 1
    }
    // Defer the request so React's development-only setup/cleanup cycle does not start an immediately aborted stream.
    const timer = window.setTimeout(() => {
      streamDocumentContent(document.id, {
        onStart: next => { if (!controller.signal.aborted) { lines = next.lines; setInfo(next) } },
        onText,
      }, controller.signal)
        .then(() => { if (!controller.signal.aborted) { if (tail) append(tail, nextLine); setStatus('done') } })
        .catch(reason => { if (!controller.signal.aborted) { setError(errorMessage(reason)); setStatus('error') } })
    }, 0)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [document.id, attempt, reading])

  const retry = () => { setSegments([]); setInfo(null); setStatus('loading'); setError(''); setAttempt(value => value + 1) }
  return { segments, info, status, error, reading, retry }
}

export type DocumentText = ReturnType<typeof useDocumentText>
