import { memo, useEffect, useRef, useState } from 'react'
import { ArrowLeftIcon } from '@phosphor-icons/react'
import { Button, Notice } from '../../components/ui'
import { CodeLines } from '../../components/PassageCard'
import { errorMessage, indexingLabel, streamDocumentContent } from '../../api'
import type { Doc } from '../../api'
import { useI18n } from '../../i18n'
import { ScanNotes } from './ScanNotes'

/** A streamed page of text; for a file read by lines, whole lines starting at line `firstLine`. */
interface Page { text: string; firstLine: number }

/** Each streamed page is its own node, so appending a page never re-renders the text already shown. */
const Segment = memo(function Segment({ text }: { text: string }) { return <span>{text}</span> })
const LineSegment = memo(function LineSegment({ page }: { page: Page }) {
  return <CodeLines content={page.text} firstLine={page.firstLine} minDigits={4} className="text-[13px] leading-6" />
})

export function DocumentReader({ document, onClose }: { document: Doc; onClose: () => void }) {
  const { t } = useI18n()
  const [segments, setSegments] = useState<Page[]>([])
  const [info, setInfo] = useState<{ title: string; chunks: number; indexed: boolean; lines: boolean } | null>(null)
  const [status, setStatus] = useState<'loading' | 'done' | 'error'>('loading')
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  // The text appears once OCR has read every page: load again then.
  const reading = document.indexingStatus === 'reading'
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => { heading.current?.focus() }, [document.id])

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

  const chunks = info?.chunks || document.chunks
  const indexed = info?.indexed ?? document.indexed !== false
  return <section aria-labelledby="document-reader-title" className="flex min-h-0 flex-1 flex-col">
    <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-10">
      <div className="min-w-0">
        <h2 id="document-reader-title" ref={heading} tabIndex={-1} className="truncate text-lg font-semibold tracking-tight outline-none">{info?.title ?? document.title}</h2>
        <p className="mt-1 text-xs text-muted">{document.ocrPages ? t.reader.recognised : t.reader.extracted} · {indexed ? indexingLabel(document) ?? t.reader.searchable(chunks) : t.reader.notIndexed}</p>
      </div>
      {/* On a phone the button keeps only its arrow, so it stays beside the title; its name stays for screen readers. */}
      <Button variant="ghost" className="-my-1 gap-2 px-3 sm:px-4" title={t.reader.close} onClick={onClose}><ArrowLeftIcon size={18} aria-hidden /><span className="sr-only sm:not-sr-only">{t.reader.close}</span></Button>
    </header>
    <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-10" tabIndex={0} role="region" aria-label={t.reader.content} aria-busy={status === 'loading'}>
      <div className="mx-auto max-w-3xl">
        <ScanNotes document={document} className="mb-4 text-sm leading-6 text-muted" />
        {status === 'error' && <div className="mb-4 space-y-4"><Notice>{error}</Notice><Button variant="secondary" onClick={() => { setSegments([]); setInfo(null); setStatus('loading'); setError(''); setAttempt(value => value + 1) }}>{t.common.tryAgain}</Button></div>}
        {segments.length > 0 && info?.lines && <div className="thin-scroll overflow-x-auto">{segments.map(page => <LineSegment key={page.firstLine} page={page} />)}</div>}
        {/* oxlint-disable-next-line react/no-array-index-key -- segments are only ever appended, so an index is a stable key */}
        {segments.length > 0 && !info?.lines && <p className="break-words whitespace-pre-wrap text-sm leading-7">{segments.map((page, index) => <Segment key={index} text={page.text} />)}</p>}
        {status === 'loading' && <p role="status" className="py-8 text-center text-sm text-muted">{segments.length ? t.reader.loadingRest : t.reader.loading}</p>}
        {status === 'done' && segments.length === 0 && <p className="py-8 text-center text-sm text-muted">{document.indexingStatus === 'reading' ? t.reader.stillReading : t.reader.empty}</p>}
      </div>
    </div>
  </section>
}
