import { ArrowClockwiseIcon, CheckCircleIcon, CircleNotchIcon, ClockIcon, FileCsvIcon, FileImageIcon, FileMdIcon, FilePdfIcon, FileTextIcon, FileTxtIcon, WarningCircleIcon, XIcon } from '@phosphor-icons/react'
import type { Icon } from '@phosphor-icons/react'
import { Button, IconButton } from '../../../components/ui'
import * as api from '../../../api'
import { useI18n } from '../../../i18n'
import { ScanNotes } from '../ScanNotes'
import { sourceSize } from './sourceList'
import type { Source } from './sourceList'
import type { SourceQueue } from './useSourceQueue'

/** Beyond this many scanned pages, one mark per page would be too thin to see: a plain bar replaces them. */
const maxPageMarks = 60

const fileIcons: Record<string, Icon> = { pdf: FilePdfIcon, md: FileMdIcon, csv: FileCsvIcon, jpg: FileImageIcon, jpeg: FileImageIcon, png: FileImageIcon, text: FileTextIcon }
const typeOf = (source: Source) => typeof source.content === 'string' ? 'text' : source.name.split('.').at(-1)!.toLowerCase()

/** Scanned pages read so far, one mark per page. */
function PagesRead({ document }: { document: api.Doc }) {
  const { t } = useI18n()
  const total = document.ocrPages ?? 0, read = document.ocrPagesRead ?? 0
  return <div role="progressbar" aria-label={t.sources.reading(read, total)} aria-valuemin={0} aria-valuemax={total} aria-valuenow={read} className="mt-3 flex h-3 gap-[3px]">
    {total <= maxPageMarks
      ? Array.from({ length: total }, (_, page) => <span key={page} className={`max-w-5 flex-1 rounded-[2px] border ${page < read ? 'border-primary bg-primary' : 'border-muted/50'}`} />)
      : <span className="h-2 flex-1 overflow-hidden rounded-full bg-subtle"><span className="block h-full rounded-full bg-primary" style={{ width: `${100 * read / total}%` }} /></span>}
  </div>
}

function SourceStatus({ source, document }: { source: Source; document?: api.Doc }) {
  const { t } = useI18n()
  if (source.state === 'invalid' || source.state === 'failed')
    return <span className="inline-flex items-center gap-1 text-xs font-medium text-danger"><WarningCircleIcon size={17} weight="fill" aria-hidden />{t.sources.sendFailed}</span>
  if (source.state === 'queued') return <span className="inline-flex items-center gap-1 text-xs text-muted"><ClockIcon size={17} aria-hidden />{t.sources.queued}</span>
  if (source.state === 'sending') return <span className="inline-flex items-center gap-1 text-xs text-muted"><CircleNotchIcon size={17} className="motion-safe:animate-spin" aria-hidden />{t.sources.sending}</span>
  if (document?.indexingStatus === 'reading')
    return <span className="inline-flex items-center gap-1 text-xs font-medium text-accent">{document.indexingError ? <ClockIcon size={17} aria-hidden /> : <CircleNotchIcon size={17} className="motion-safe:animate-spin" aria-hidden />}{api.indexingLabel(document)}</span>
  if (document?.indexingStatus === 'pending')
    return <span className="inline-flex items-center gap-1 text-xs font-medium text-accent" title={t.sources.indexingProgress(document.indexedChunks ?? 0, document.chunks)}><CircleNotchIcon size={17} className="motion-safe:animate-spin" aria-hidden />{t.sources.indexing(api.indexingPercent(document))}</span>
  if (document?.indexingStatus === 'failed')
    return <span className="inline-flex items-center gap-1 text-xs font-medium text-danger"><WarningCircleIcon size={17} weight="fill" aria-hidden />{api.indexingLabel(document)}</span>
  return <span className="inline-flex items-center gap-1 text-xs font-medium text-accent"><CheckCircleIcon size={17} weight="fill" aria-hidden />{document?.indexed === false ? t.sources.readingOnly : t.sources.added}</span>
}

/** The title, editable until the source is sent; then it opens the document. */
function SourceTitle({ source, document, queue, onOpen }: { source: Source; document?: api.Doc; queue: SourceQueue; onOpen: (document: api.Doc) => void }) {
  const { t } = useI18n()
  if (source.state === 'queued')
    return <input aria-label={t.sources.titleOf(source.name)} className="field min-h-9 py-1.5" maxLength={256} value={source.title} onChange={event => queue.update(source.key, { title: event.target.value })} disabled={queue.sending} />
  if (document) return <button type="button" className="block max-w-full truncate text-left text-sm font-medium underline-offset-4 hover:underline" aria-label={t.sources.open(source.title)} onClick={() => onOpen(document)}>{source.title}</button>
  return <span className="block truncate text-sm font-medium">{source.title}</span>
}

/** A source of the list, from its choice to the end of its indexing. `document` is set once the server saved it. */
export function SourceRow({ source, document, queue, onOpen }: { source: Source; document?: api.Doc; queue: SourceQueue; onOpen: (document: api.Doc) => void }) {
  const { t } = useI18n()
  const SourceIcon = fileIcons[typeOf(source)] ?? FileTxtIcon
  const detail = document && document.chunks > 0 ? `${sourceSize(source)} · ${t.common.passages(document.chunks)}` : sourceSize(source)
  const error = source.error ?? document?.indexingError
  const reading = document?.indexingStatus === 'reading'
  return <li className="rise-in rounded-control border border-line bg-surface px-4 py-3">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <SourceIcon size={22} className="shrink-0 text-ink" aria-hidden />
      <div className="min-w-0 flex-1 basis-48">
        <SourceTitle source={source} document={document} queue={queue} onOpen={onOpen} />
        <span className="mt-0.5 block truncate text-xs text-muted">{typeof source.content === 'string' ? t.sources.pastedText : source.name} · {detail}</span>
      </div>
      <span className="shrink-0"><SourceStatus source={source} document={document} /></span>
      <div className="flex shrink-0">
        {source.state === 'failed' && <IconButton label={t.sources.retry(source.name)} disabled={queue.sending} onClick={() => queue.update(source.key, { state: 'queued', error: undefined })}><ArrowClockwiseIcon size={18} /></IconButton>}
        {document?.indexingStatus === 'failed' && document.canWrite !== false && <Button variant="ghost" className="px-3 text-xs" onClick={() => queue.retryIndexing(source, document.id)}><ArrowClockwiseIcon size={16} aria-hidden />{api.failedReading(document) ? t.sources.retryReading : t.sources.retryIndexing}</Button>}
        {source.state !== 'sending' && <IconButton label={t.sources.remove(source.name)} disabled={queue.sending && source.state === 'queued'} onClick={() => queue.remove(source.key)}><XIcon size={18} /></IconButton>}
      </div>
    </div>
    {document && reading && <PagesRead document={document} />}
    {error && <p className={`mt-2 text-xs leading-5 ${reading ? 'text-muted' : 'text-danger'}`}>{error}</p>}
    {document && <ScanNotes document={document} className="mt-2 text-xs leading-5 text-muted" />}
  </li>
}
