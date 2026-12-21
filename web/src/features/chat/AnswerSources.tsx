import { flushSync } from 'react-dom'
import { CaretDownIcon, WarningIcon } from '@phosphor-icons/react'
import type { CitedPassage, CitedSources } from '../../api'
import { CodeLines, SourceHeader } from '../../components/PassageCard'
import { useI18n } from '../../i18n'
import { sourceCardId } from './citations'

/** The number of a source, as the chip in the answer shows it. */
export function SourceNumber({ number }: { number: number }) {
  return <span aria-hidden className="inline-flex size-[1.15rem] shrink-0 items-center justify-center rounded-full bg-accent text-[10px] font-semibold text-white">{number}</span>
}

/** A citation of the answer: a numbered chip that opens its passage below the answer and brings it into view. */
export function CitationChip({ answerId, passage, onOpen }: { answerId: number; passage: CitedPassage | undefined; onOpen: (number: number) => void }) {
  const { t } = useI18n()
  if (!passage) return null
  return <button type="button" aria-label={t.chat.citation(passage.number, passage.documentTitle, passage.passageNumber)} title={`${passage.documentTitle} · ${t.explore.passage(passage.passageNumber)}`}
    className="relative mx-0.5 inline-flex align-[1px] after:absolute after:-inset-2 hover:opacity-80"
    onClick={() => {
      // The passage is rendered open before it is scrolled to, so that its whole text comes into view.
      flushSync(() => onOpen(passage.number))
      const toggle = document.getElementById(sourceCardId(answerId, passage.number))
      toggle?.parentElement?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
      toggle?.focus({ preventScroll: true })
    }}><SourceNumber number={passage.number} /></button>
}

/** One line of a passage, to recognise it while it is folded. */
const excerpt = (passage: CitedPassage) => passage.firstLine != null
  ? passage.content.split('\n').map(line => line.trim()).find(Boolean) ?? ''
  : passage.content.replace(/\s+/g, ' ').trim()

/**
 * One cited passage: a row with its number, its passage or line range and a one-line excerpt, which opens on its text.
 * Code keeps a teal rule and its numbered lines.
 */
function SourcePassage({ answerId, passage, open, onToggle }: { answerId: number; passage: CitedPassage; open: boolean; onToggle: () => void }) {
  const { t } = useI18n()
  const id = sourceCardId(answerId, passage.number)
  const code = passage.firstLine != null
  const place = code ? t.common.lines(passage.firstLine!, passage.lastLine ?? passage.firstLine!) : passage.page != null ? `${t.sources.page(passage.page)} · ${t.explore.passage(passage.passageNumber)}` : t.explore.passage(passage.passageNumber)
  const label = passage.doubtful ? `${place} · ${t.sources.toCheck}` : place
  return <div className={`rise-in overflow-hidden rounded-control border-l-2 bg-surface ${code ? 'border-chart-teal' : 'border-accent'}`} style={{ animationDelay: `${passage.number * 90}ms` }}>
    <button type="button" id={id} aria-expanded={open} aria-controls={`${id}-text`} aria-label={t.chat.sourceToggle(passage.number, label)} onClick={onToggle}
      className="flex min-h-11 w-full min-w-0 items-center gap-2 py-2 pr-3 pl-3 text-left transition-colors hover:bg-subtle focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
      <SourceNumber number={passage.number} />
      <span className={`shrink-0 text-[11px] font-medium ${code ? 'text-chart-deep-teal' : 'text-accent'}`}>{label}</span>
      <span aria-hidden className={`min-w-0 flex-1 truncate text-xs text-muted ${open ? 'invisible' : ''}`}>{excerpt(passage)}</span>
      <CaretDownIcon size={14} aria-hidden className={`shrink-0 text-muted transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
    </button>
    {open && passage.doubtful && <p className="flex items-start gap-1.5 pr-3 pb-2 pl-3.5 text-xs leading-5 text-muted"><WarningIcon size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden />{t.sources.doubtfulPassage}</p>}
    {open && (code
      ? <div id={`${id}-text`} className="thin-scroll overflow-x-auto pr-3 pb-2.5 pl-3"><CodeLines content={passage.content} firstLine={passage.firstLine!} className="text-[11px] leading-5" /></div>
      : <div id={`${id}-text`} className="pr-3 pb-3 pl-3.5 text-sm leading-6 whitespace-pre-wrap [overflow-wrap:anywhere]">{passage.content}</div>)}
  </div>
}

/**
 * The passages an answer cites, grouped by document in order of first citation. Each is folded to one row and opens
 * from its row, or from a citation chip in the answer.
 */
export function AnswerSources({ answerId, sources, open, onToggle }: { answerId: number; sources: CitedSources; open: readonly number[]; onToggle: (number: number) => void }) {
  const { t } = useI18n()
  const byDocument = new Map<number, CitedPassage[]>()
  for (const passage of sources.passages) byDocument.set(passage.documentId, [...byDocument.get(passage.documentId) ?? [], passage])
  const groups = [...byDocument.values()]
  return <section aria-label={t.chat.sourcesTitle} className="mt-7 border-t border-line pt-5">
    <h2 className="eyebrow mb-4">{t.chat.sourcesTitle}</h2>
    <div className="space-y-4">
      {groups.map(group => <div key={group[0].documentId} className="min-w-0 space-y-1.5">
        <SourceHeader title={group[0].documentTitle} repository={group[0].repository} path={group[0].path} className="rise-in" />
        {group.map(passage => <SourcePassage key={passage.number} answerId={answerId} passage={passage}
          open={open.includes(passage.number)} onToggle={() => onToggle(passage.number)} />)}
      </div>)}
    </div>
  </section>
}
