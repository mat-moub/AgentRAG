import { ArrowRightIcon, CheckCircleIcon, CheckIcon, FileTextIcon, StackIcon } from '@phosphor-icons/react'
import type { IngestionProgress as Progress } from '../../api'
import { ProgressRing } from '../../components/ProgressRing'
import { formatNumber, messages, useI18n } from '../../i18n'
import { estimateIngestion, formatDuration } from './ingestionTiming'
import type { IngestionTiming } from './ingestionTiming'

interface FiguresProps {
  progress: Progress | null; timing: IngestionTiming; now: number; startedAt: number
  advance: { count: number; added: number }
}

/** What the server is doing, in words. */
function stageText(progress: Progress | null, now: number) {
  const { ingestion } = messages()
  switch (progress?.stage) {
    case 'rateLimited': {
      const retryAt = progress.retryAt ? Date.parse(progress.retryAt) : 0
      const wait = Number.isFinite(retryAt) ? Math.max(0, Math.ceil((retryAt - now) / 1000)) : 0
      return wait > 0 ? ingestion.rateLimited(wait, progress.retryAttempt) : ingestion.retrying
    }
    case 'saving': return ingestion.saving
    case 'embedding': return ingestion.indexing
    case 'chunking': return ingestion.chunking
    default: return ingestion.sending
  }
}

/** Progress of a document being indexed. `note` (default true) adds the advice to keep the window open. */
export function IngestionProgress({ title, progress, timing, now, startedAt, advance, note = true }: FiguresProps & {
  title: string; note?: boolean
}) {
  const { t } = useI18n()
  const completed = progress?.completedChunks ?? 0
  const total = progress?.totalChunks ?? 0
  const saving = progress?.stage === 'saving'
  const percent = saving ? 95 : total ? Math.min(90, Math.round(5 + 85 * completed / total)) : 0

  return <section className="space-y-7 motion-safe:animate-enter" aria-label={t.ingestion.preparing}>
    <div><p className="eyebrow">{t.ingestion.preparing}</p><h3 className="mt-3 font-display text-3xl leading-tight tracking-tight sm:text-4xl">{t.ingestion.soon}</h3>
      <p className="mt-4 flex min-w-0 items-center gap-2 text-sm"><FileTextIcon size={20} className="shrink-0" aria-hidden /><span className="truncate" title={title}>{title}</span></p>
    </div>
    <div className="flex flex-col items-center gap-5 min-[400px]:flex-row min-[400px]:items-center">
      <ProgressRing percent={percent} label={t.ingestion.progress} />
      <Figures progress={progress} timing={timing} now={now} startedAt={startedAt} advance={advance} />
    </div>
    <Steps split={total > 0} saving={saving} />
    {note && <p className="text-center text-xs leading-5 text-muted">{progress?.stage === 'rateLimited' ? t.ingestion.keptWhileWaiting : t.ingestion.keepOpen}</p>}
  </section>
}

/** The passages indexed so far, the time left and the time spent. */
function Figures({ progress, timing, now, startedAt, advance }: FiguresProps) {
  const { t } = useI18n()
  const total = progress?.totalChunks ?? 0
  const estimate = estimateIngestion(timing, progress, now)
  const rate = estimate && progress?.stage !== 'rateLimited' ? t.ingestion.rate(formatNumber(estimate.rate, { minimumFractionDigits: 1, maximumFractionDigits: 1 })) : ''
  return <div className="min-w-0 flex-1 space-y-2 self-stretch min-[400px]:self-auto">
    <p role="status" className="text-sm font-semibold leading-6">{stageText(progress, now)}</p>
    <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted tabular-nums">
      <span>{total ? t.ingestion.prepared(progress?.completedChunks ?? 0, total) : t.ingestion.preparingShort}</span>
      {advance.added > 0 && <span key={advance.count} aria-hidden="true" className="ingestion-added inline-flex items-center gap-1 text-xs font-medium text-accent"><CheckIcon size={13} />+{advance.added}</span>}
    </p>
    <p className="text-sm text-muted tabular-nums">{progress?.stage === 'saving' ? t.ingestion.finalizing : estimate ? t.ingestion.remaining(formatDuration(estimate.seconds)) : t.ingestion.estimating}</p>
    <p className="text-xs text-muted tabular-nums">{t.ingestion.elapsed(Math.max(0, Math.floor((now - startedAt) / 1000)))}{rate}</p>
  </div>
}

/** The three steps of the indexing. `split`: the document is already cut into passages. */
function Steps({ split, saving }: { split: boolean; saving: boolean }) {
  const { t } = useI18n()
  const indexing = split && !saving
  return <ol aria-label={t.ingestion.steps} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-3 border-t border-line pt-5 text-xs sm:text-sm">
    <li className={`flex items-center gap-1.5 ${split ? 'text-accent' : 'text-muted'}`}><CheckCircleIcon size={19} weight={split ? 'fill' : 'regular'} aria-hidden />{t.ingestion.split}</li>
    <li aria-hidden="true" className="text-muted"><ArrowRightIcon size={16} /></li>
    <li aria-current={indexing ? 'step' : undefined} className={`flex items-center gap-1.5 ${indexing ? 'font-semibold' : 'text-muted'}`}><StackIcon size={19} aria-hidden />{t.ingestion.indexingStep}</li>
    <li aria-hidden="true" className="text-muted"><ArrowRightIcon size={16} /></li>
    <li aria-current={saving ? 'step' : undefined} className={`flex items-center gap-1.5 ${saving ? 'font-semibold' : 'text-muted'}`}><FileTextIcon size={19} aria-hidden />{t.ingestion.saved}</li>
  </ol>
}
