import type { CitedPassage, CitedSources } from '../../api'
import { CodePassageCard, PassageCard, SourceHeader } from '../../components/PassageCard'
import { useI18n } from '../../i18n'
import { sourceCardId } from './citations'

/** The number of a source, as the chip in the answer shows it. */
export function SourceNumber({ number }: { number: number }) {
  return <span aria-hidden className="inline-flex size-[1.15rem] shrink-0 items-center justify-center rounded-full bg-accent text-[10px] font-semibold text-white">{number}</span>
}

/** A citation of the answer: a numbered chip that brings its passage into view below the answer. */
export function CitationChip({ answerId, passage }: { answerId: number; passage: CitedPassage | undefined }) {
  const { t } = useI18n()
  if (!passage) return null
  return <button type="button" aria-label={t.chat.citation(passage.number, passage.documentTitle, passage.passageNumber)} title={`${passage.documentTitle} · ${t.explore.passage(passage.passageNumber)}`}
    className="relative mx-0.5 inline-flex align-[1px] after:absolute after:-inset-2 hover:opacity-80"
    onClick={() => {
      const card = document.getElementById(sourceCardId(answerId, passage.number))
      card?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
      card?.focus({ preventScroll: true })
    }}><SourceNumber number={passage.number} /></button>
}

/**
 * The passages an answer cites, grouped by document in order of first citation: each as the passage card of a
 * document, or the numbered lines of a code file. They appear one after the other once the answer is complete.
 */
export function AnswerSources({ answerId, sources }: { answerId: number; sources: CitedSources }) {
  const { t } = useI18n()
  const byDocument = new Map<number, CitedPassage[]>()
  for (const passage of sources.passages) byDocument.set(passage.documentId, [...byDocument.get(passage.documentId) ?? [], passage])
  const groups = [...byDocument.values()]
  return <section aria-label={t.chat.sourcesTitle} className="mt-7 border-t border-line pt-5">
    <h2 className="eyebrow mb-4">{t.chat.sourcesTitle}</h2>
    <div className="space-y-5">
      {groups.map(group => <div key={group[0].documentId} className="min-w-0 space-y-2">
        <SourceHeader title={group[0].documentTitle} repository={group[0].repository} path={group[0].path} className="rise-in" />
        {group.map(passage => {
          const card = { id: sourceCardId(answerId, passage.number), className: 'rise-in focus:outline-2 focus:outline-accent', style: { animationDelay: `${passage.number * 90}ms` } }
          return passage.firstLine != null
            ? <CodePassageCard key={passage.number} {...card} content={passage.content} firstLine={passage.firstLine}
              label={<><SourceNumber number={passage.number} />{t.common.lines(passage.firstLine, passage.lastLine ?? passage.firstLine)}</>} />
            : <PassageCard key={passage.number} {...card} label={<><SourceNumber number={passage.number} />{t.explore.passage(passage.passageNumber)}</>}>
              <span className="whitespace-pre-wrap">{passage.content}</span>
            </PassageCard>
        })}
      </div>)}
    </div>
  </section>
}
