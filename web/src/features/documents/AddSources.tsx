import { useEffect, useRef, useState } from 'react'
import type { DragEvent } from 'react'
import {
  ArrowClockwiseIcon, ArrowLeftIcon, CheckCircleIcon, CircleNotchIcon, ClockIcon, FileCsvIcon, FileMdIcon, FilePdfIcon, FileTextIcon,
  FileTxtIcon, GitBranchIcon, UploadSimpleIcon, WarningCircleIcon, XIcon,
} from '@phosphor-icons/react'
import type { Icon } from '@phosphor-icons/react'
import { Button, Field, IconButton } from '../../components/ui'
import { FolderSelect } from '../../components/FolderSelect'
import * as api from '../../api'
import { formatNumber, useI18n } from '../../i18n'
import type { LibraryState } from './useLibrary'

const maxFileBytes = 10 * 1024 * 1024
const accepted = /\.(pdf|txt|md|csv)$/i

/** A file or a pasted text in the list. `documentId` is set once the server saved it; its indexing is then read from the library. */
type Source = {
  key: string
  name: string
  title: string
  content: File | string
  state: 'invalid' | 'queued' | 'sending' | 'failed' | 'added'
  error?: string
  documentId?: number
}

const iconFor = (source: Source): Icon => typeof source.content === 'string' ? FileTextIcon
  : /\.pdf$/i.test(source.name) ? FilePdfIcon : /\.md$/i.test(source.name) ? FileMdIcon : /\.csv$/i.test(source.name) ? FileCsvIcon : FileTxtIcon

let nextKey = 0

/**
 * The page where sources are added: several files at once, pasted text, or a code repository. Files are sent one after
 * the other; each upload ends as soon as the server has saved the passages, and the embedding goes on in the background,
 * so the row then follows the document's indexing through the library.
 */
export function AddSources({ library, folderId, onFolderChange, onBack, onConnect, onOpen }: {
  library: LibraryState; folderId: number | null; onFolderChange: (id: number | null) => void
  onBack: () => void; onConnect: (parentId: number | null) => void; onOpen: (document: api.Doc) => void
}) {
  const { t } = useI18n()
  const [sources, setSources] = useState<Source[]>([])
  const [index, setIndex] = useState(true)
  const [sending, setSending] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [pasteTitle, setPasteTitle] = useState('')
  const [pasteText, setPasteText] = useState('')
  const dragDepth = useRef(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const request = useRef<AbortController | null>(null)
  const writable = library.folders.filter(folder => folder.canWrite)
  const destinationUnavailable = folderId !== null && !writable.some(folder => folder.id === folderId)
  const queued = sources.filter(source => source.state === 'queued')

  useEffect(() => () => request.current?.abort(), [])
  // Leaving the page while a file is being sent would cancel it; once saved, indexing no longer needs the page.
  useEffect(() => {
    if (!sending) return
    const preventUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', preventUnload)
    return () => window.removeEventListener('beforeunload', preventUnload)
  }, [sending])

  const update = (key: string, change: Partial<Source>) => setSources(current => current.map(source => source.key === key ? { ...source, ...change } : source))

  function addFiles(files: FileList | null) {
    if (!files?.length) return
    const added = Array.from(files, (file): Source => {
      const valid = accepted.test(file.name) && file.size > 0 && file.size <= maxFileBytes
      return {
        key: `source-${nextKey++}`, name: file.name, title: file.name.replace(/\.[^.]+$/, ''), content: file,
        state: valid ? 'queued' : 'invalid', error: valid ? undefined : t.documents.invalidFile,
      }
    })
    setSources(current => [...current, ...added])
  }

  function addPastedText() {
    const text = pasteText.trim()
    if (!text) return
    const title = pasteTitle.trim() || t.sources.pastedText
    setSources(current => [...current, { key: `source-${nextKey++}`, name: title, title, content: text, state: 'queued' }])
    setPasteTitle(''); setPasteText('')
  }

  async function send() {
    if (sending || destinationUnavailable) return
    const batch = sources.filter(source => source.state === 'queued' && source.title.trim())
    if (!batch.length) return
    setSending(true)
    request.current = new AbortController()
    try {
      for (const source of batch) {
        if (request.current.signal.aborted) return
        update(source.key, { state: 'sending', error: undefined })
        try {
          const document = await library.add(source.title.trim(), source.content, undefined, request.current.signal, folderId, index)
          update(source.key, { state: 'added', documentId: document.id })
        } catch (failure) {
          if (request.current.signal.aborted) return
          // One file refused (too much text, unreadable PDF…) does not stop the others.
          update(source.key, { state: 'failed', error: api.errorMessage(failure) })
        }
      }
    } finally { setSending(false) }
  }

  function dragProps() {
    const files = (event: DragEvent) => event.dataTransfer.types.includes('Files')
    return {
      onDragEnter: (event: DragEvent) => { if (!files(event)) return; event.preventDefault(); dragDepth.current += 1; setDragging(true) },
      onDragOver: (event: DragEvent) => { if (!files(event)) return; event.preventDefault(); event.dataTransfer.dropEffect = 'copy' },
      onDragLeave: (event: DragEvent) => { event.preventDefault(); dragDepth.current = Math.max(0, dragDepth.current - 1); if (dragDepth.current === 0) setDragging(false) },
      onDrop: (event: DragEvent) => { if (!files(event)) return; event.preventDefault(); dragDepth.current = 0; setDragging(false); addFiles(event.dataTransfer.files) },
    }
  }

  function size(source: Source) {
    if (typeof source.content === 'string') return t.sources.characters(formatNumber(source.content.length))
    const bytes = source.content.size
    return bytes < 1024 * 1024 ? t.documents.kilobytes(Math.max(1, Math.round(bytes / 1024)))
      : t.documents.megabytes(formatNumber(bytes / (1024 * 1024), { minimumFractionDigits: 1, maximumFractionDigits: 1 }))
  }

  function status(source: Source) {
    const document = source.documentId === undefined ? undefined : library.documents.find(d => d.id === source.documentId)
    if (source.state === 'invalid' || source.state === 'failed')
      return <span className="inline-flex items-center gap-1 text-xs font-medium text-danger"><WarningCircleIcon size={17} weight="fill" aria-hidden />{t.sources.sendFailed}</span>
    if (source.state === 'queued') return <span className="inline-flex items-center gap-1 text-xs text-muted"><ClockIcon size={17} aria-hidden />{t.sources.queued}</span>
    if (source.state === 'sending') return <span className="inline-flex items-center gap-1 text-xs text-muted"><CircleNotchIcon size={17} className="motion-safe:animate-spin" aria-hidden />{t.sources.sending}</span>
    if (document?.indexingStatus === 'pending')
      return <span className="inline-flex items-center gap-1 text-xs font-medium text-accent" title={t.sources.indexingProgress(document.indexedChunks ?? 0, document.chunks)}><CircleNotchIcon size={17} className="motion-safe:animate-spin" aria-hidden />{t.sources.indexing(api.indexingPercent(document))}</span>
    if (document?.indexingStatus === 'failed')
      return <span className="inline-flex items-center gap-1 text-xs font-medium text-danger"><WarningCircleIcon size={17} weight="fill" aria-hidden />{t.sources.indexingFailed}</span>
    return <span className="inline-flex items-center gap-1 text-xs font-medium text-accent"><CheckCircleIcon size={17} weight="fill" aria-hidden />{document?.indexed === false ? t.sources.readingOnly : t.sources.added}</span>
  }

  function row(source: Source) {
    const SourceIcon = iconFor(source)
    const document = source.documentId === undefined ? undefined : library.documents.find(d => d.id === source.documentId)
    const detail = document ? `${size(source)} · ${t.common.passages(document.chunks)}` : size(source)
    const error = source.error ?? document?.indexingError
    return <li key={source.key} className="rise-in rounded-control border border-line bg-surface px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <SourceIcon size={22} className="shrink-0 text-ink" aria-hidden />
        <div className="min-w-0 flex-1 basis-48">
          {source.state === 'queued'
            ? <input aria-label={t.sources.titleOf(source.name)} className="field min-h-9 py-1.5" maxLength={256} value={source.title} onChange={event => update(source.key, { title: event.target.value })} disabled={sending} />
            : document ? <button type="button" className="block max-w-full truncate text-left text-sm font-medium underline-offset-4 hover:underline" aria-label={t.sources.open(source.title)} onClick={() => onOpen(document)}>{source.title}</button>
              : <span className="block truncate text-sm font-medium">{source.title}</span>}
          <span className="mt-0.5 block truncate text-xs text-muted">{typeof source.content === 'string' ? t.sources.pastedText : source.name} · {detail}</span>
        </div>
        <span className="shrink-0">{status(source)}</span>
        <div className="flex shrink-0">
          {source.state === 'failed' && <IconButton label={t.sources.retry(source.name)} disabled={sending} onClick={() => update(source.key, { state: 'queued', error: undefined })}><ArrowClockwiseIcon size={18} /></IconButton>}
          {document?.indexingStatus === 'failed' && document.canWrite !== false && <Button variant="ghost" className="px-3 text-xs" onClick={() => { update(source.key, { error: undefined }); void library.retryIndexing(document.id).catch(failure => update(source.key, { error: api.errorMessage(failure) })) }}><ArrowClockwiseIcon size={16} aria-hidden />{t.sources.retryIndexing}</Button>}
          {source.state !== 'sending' && <IconButton label={t.sources.remove(source.name)} disabled={sending && source.state === 'queued'} onClick={() => setSources(current => current.filter(s => s.key !== source.key))}><XIcon size={18} /></IconButton>}
        </div>
      </div>
      {error && <p className="mt-2 text-xs leading-5 text-danger">{error}</p>}
    </li>
  }

  return <div className="min-h-0 flex-1 overflow-y-auto">
    <div className="mx-auto w-full max-w-3xl space-y-8 px-5 py-6 sm:px-10 sm:py-8">
      <div className="space-y-2">
        <Button variant="ghost" className="-ml-3 px-3" onClick={onBack}><ArrowLeftIcon size={18} aria-hidden />{t.sources.back}</Button>
        <h1 className="font-display text-3xl">{t.sources.title}</h1>
        <p className="text-sm leading-6 text-muted">{t.sources.description}</p>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <label htmlFor="sources-destination" className="block text-sm font-medium">{t.documents.destination}</label>
          <FolderSelect id="sources-destination" label={t.documents.destination} folders={writable} value={folderId} onValueChange={onFolderChange} disabled={sending} unavailableLabel={t.documents.destinationUnwritable} aria-describedby="sources-destination-help" />
          <p id="sources-destination-help" className="text-xs leading-5 text-muted">{destinationUnavailable ? t.documents.accessChanged : folderId && writable.find(f => f.id === folderId)?.shareRootId ? t.documents.everyoneCanConsult : t.documents.onlyYou}</p>
        </div>
        <div className="flex items-start gap-3 sm:pt-8">
          <input id="sources-index" type="checkbox" className="mt-1 size-4 shrink-0 accent-primary" checked={index} onChange={event => setIndex(event.target.checked)} disabled={sending} aria-describedby="sources-index-help" />
          <div><label htmlFor="sources-index" className="text-sm font-medium">{t.documents.index}</label><p id="sources-index-help" className="text-xs leading-5 text-muted">{index ? t.documents.indexHelp : t.documents.noIndexHelp}</p></div>
        </div>
      </div>

      <section aria-labelledby="sources-files" className="space-y-3">
        <h2 id="sources-files" className="sr-only">{t.sources.files}</h2>
        <input ref={fileInput} type="file" multiple hidden aria-label={t.sources.files} accept=".pdf,.txt,.md,.csv" onChange={event => { addFiles(event.target.files); event.target.value = '' }} />
        {/* oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- dropping files is a shortcut; the choose button stays keyboard accessible */}
        <div {...dragProps()} className={`flex flex-col gap-4 rounded-panel border border-dashed p-5 transition-colors sm:flex-row sm:items-center ${dragging ? 'border-accent bg-accent/10 ring-2 ring-accent/20' : 'border-line bg-surface'}`}>
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <UploadSimpleIcon size={26} className="shrink-0 text-accent" aria-hidden />
            <div className="min-w-0"><p className="text-sm font-medium" role="status">{dragging ? t.sources.dropActive : t.sources.dropHere}</p><p className="mt-1 text-xs leading-5 text-muted">{t.sources.orChoose} · {t.sources.fileHelp}</p></div>
          </div>
          <Button variant="secondary" onClick={() => fileInput.current?.click()}>{t.sources.choose}</Button>
        </div>
      </section>

      <section aria-labelledby="sources-list" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="sources-list" className="text-sm font-semibold">{t.sources.listTitle} <span className="ml-1 text-xs font-normal text-muted">{sources.length}</span></h2>
          {sources.some(source => source.state === 'added') && <Button variant="ghost" className="px-3 text-xs" disabled={sending} onClick={() => setSources(current => current.filter(source => source.state !== 'added'))}>{t.sources.clearAdded}</Button>}
        </div>
        {sources.length ? <ul className="space-y-2" aria-label={t.sources.listTitle} aria-live="polite">{sources.map(row)}</ul> : <p className="text-sm text-muted">{t.sources.empty}</p>}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs leading-5 text-muted">{t.sources.background}</p>
          <Button className="shrink-0" busy={sending} disabled={!queued.length || destinationUnavailable || queued.some(source => !source.title.trim())} onClick={() => void send()}>{t.sources.addAll(queued.length)}</Button>
        </div>
      </section>

      <details className="group rounded-panel border border-line bg-surface p-5">
        <summary className="cursor-pointer text-sm font-semibold">{t.sources.pasteTitle}</summary>
        <div className="mt-4 space-y-4">
          <Field label={t.documents.title} placeholder={t.documents.titlePlaceholder} maxLength={256} value={pasteTitle} onChange={event => setPasteTitle(event.target.value)} />
          <div className="space-y-2"><label htmlFor="sources-paste" className="block text-sm font-medium">{t.documents.content}</label><textarea id="sources-paste" className="field min-h-32 resize-y" rows={5} placeholder={t.documents.contentPlaceholder} value={pasteText} onChange={event => setPasteText(event.target.value)} /></div>
          <Button variant="secondary" disabled={!pasteText.trim()} onClick={addPastedText}>{t.sources.pasteAdd}</Button>
        </div>
      </details>

      <section aria-labelledby="sources-repository" className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-5 sm:flex-row sm:items-center">
        <GitBranchIcon size={26} className="shrink-0 text-accent" aria-hidden />
        <div className="min-w-0 flex-1"><h2 id="sources-repository" className="text-sm font-semibold">{t.sources.repositoryTitle}</h2><p className="mt-1 text-xs leading-5 text-muted">{t.sources.repositoryText}</p></div>
        <Button variant="secondary" onClick={() => onConnect(folderId)}>{t.sources.connect}</Button>
      </section>
    </div>
  </div>
}
