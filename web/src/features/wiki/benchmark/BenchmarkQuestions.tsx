import { useState } from 'react'
import { ArrowsClockwiseIcon, CaretRightIcon, CoinsIcon, FileTextIcon, LockSimpleIcon, PencilSimpleIcon, PlusIcon, SparkleIcon, TrashIcon, WarningIcon } from '@phosphor-icons/react'
import type { BenchmarkQuestion, Doc } from '../../../api'
import { Button, Dialog, DialogFooter, IconButton } from '../../../components/ui'
import { useI18n } from '../../../i18n'
import { formatCost, maxActiveQuestions, minQuestions } from './benchmarkMeasures'
import { BenchmarkQuestionDialog } from './BenchmarkQuestionDialog'
import { IconLine } from './IconLine'
import type { BenchmarkState } from './useBenchmark'

/** The questions of the benchmark: whoever can write to the folder changes them, the others read them. */
export function BenchmarkQuestions({ wikiId, questions, documents, state, canWrite }: {
  wikiId: number; questions: BenchmarkQuestion[]; documents: Doc[]; state: BenchmarkState; canWrite: boolean
}) {
  const { t } = useI18n()
  const b = t.benchmark
  const [editing, setEditing] = useState<BenchmarkQuestion | 'new' | null>(null)
  const [removing, setRemoving] = useState<BenchmarkQuestion | null>(null)
  const [proposing, setProposing] = useState(false)
  const propose = () => { setProposing(true); void state.propose().finally(() => setProposing(false)) }
  const active = questions.filter(question => question.enabled).length
  const full = active >= maxActiveQuestions
  return <section aria-label={b.questionList} className="space-y-2">
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1 basis-52">
        <h3 className="text-lg font-semibold tracking-tight">{b.activeQuestions(active, maxActiveQuestions)}</h3>
        <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm leading-6 text-muted">
          {state.estimate && active > 0 && <IconLine icon={CoinsIcon}>≈ {formatCost(state.estimate.costUsd)}</IconLine>}
          {active < minQuestions && <IconLine icon={WarningIcon}>{b.fewQuestions(minQuestions)}</IconLine>}
          {!canWrite && <IconLine icon={LockSimpleIcon}>{b.readOnly}</IconLine>}
        </p>
      </div>
      {canWrite && <div className="flex gap-2">
        <Button variant="secondary" disabled={state.busy} onClick={propose}><SparkleIcon size={18} aria-hidden />{proposing ? b.proposing : b.propose}</Button>
        <Button variant="secondary" onClick={() => setEditing('new')}><PlusIcon size={18} aria-hidden />{b.add}</Button>
      </div>}
    </div>
    {state.settings && <label className="flex min-h-11 w-fit items-center gap-3.5 text-sm">
      <input type="checkbox" checked={state.settings.afterRefresh} disabled={!canWrite || state.busy} onChange={event => void state.measureAfterRefresh(event.target.checked)} className="size-5 shrink-0 accent-primary" />
      <IconLine icon={ArrowsClockwiseIcon}>{b.afterRefresh}</IconLine>
    </label>}
    {questions.length === 0 ? <p className="border-t border-line py-6 text-muted">{b.noQuestions}</p>
      : <ul className="border-t border-line">{questions.map(question => <li key={question.id} className="flex items-start gap-x-3.5 border-b border-line pt-4 pb-1">
        <input id={`benchmark-question-${question.id}`} type="checkbox" checked={question.enabled} disabled={!canWrite || state.busy || (full && !question.enabled)}
          title={full && !question.enabled ? b.full(maxActiveQuestions) : undefined} onChange={event => void state.enable(question.id, event.target.checked)} className="mt-0.5 size-5 shrink-0 accent-primary" />
        <div className={`min-w-0 flex-1 basis-0 ${question.enabled ? '' : 'opacity-60'}`}>
          <label htmlFor={`benchmark-question-${question.id}`} className="block text-[15.5px] leading-6 font-medium break-words">{question.text}</label>
          <Expected facts={question.expectedFacts} source={documents.find(document => document.id === question.sourceDocumentId)?.title} />
        </div>
        {canWrite && <div className="-mt-2.5 -mr-2 flex">
          <IconButton label={b.edit(question.text)} title={b.editShort} onClick={() => setEditing(question)}><PencilSimpleIcon size={20} aria-hidden /></IconButton>
          <IconButton label={b.remove(question.text)} title={b.removeShort} onClick={() => setRemoving(question)}><TrashIcon size={20} aria-hidden /></IconButton>
        </div>}
      </li>)}</ul>}
    {editing && <BenchmarkQuestionDialog wikiId={wikiId} question={editing === 'new' ? null : editing} documents={documents} onClose={() => setEditing(null)}
      onSaved={() => { setEditing(null); void state.reload() }} />}
    {removing && <Dialog title={b.removeTitle} description={removing.text} onClose={() => setRemoving(null)} dismissible={!state.busy}>
      <p className="text-sm leading-6 text-muted">{b.removeText}</p>
      <DialogFooter><Button variant="secondary" disabled={state.busy} onClick={() => setRemoving(null)}>{t.common.cancel}</Button>
        <Button variant="danger" busy={state.busy} onClick={() => void state.remove(removing.id).then(() => setRemoving(null))}>{b.removeShort}</Button></DialogFooter>
    </Dialog>}
  </section>
}

/** What a right answer states, folded so that the list stays short, and the document that says it. */
function Expected({ facts, source }: { facts: string[]; source?: string }) {
  const { t } = useI18n()
  return <details className="group text-sm text-muted">
    <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 [&::-webkit-details-marker]:hidden">
      <span className="inline-flex items-center gap-1.5"><CaretRightIcon size={14} className="transition-transform group-open:rotate-90" aria-hidden />{t.benchmark.facts(facts.length)}</span>
      {source && <IconLine icon={FileTextIcon}>{source}</IconLine>}
    </summary>
    <ul className="space-y-1 pb-1 pl-5">{facts.map(fact => <li key={fact} className="break-words">{fact}</li>)}</ul>
  </details>
}
