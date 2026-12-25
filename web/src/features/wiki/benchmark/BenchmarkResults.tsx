import { useState } from 'react'
import { ArrowsClockwiseIcon, CalendarBlankIcon, CheckCircleIcon, ClockCounterClockwiseIcon, EqualsIcon, EyeSlashIcon, HandPalmIcon, HourglassMediumIcon, LightningIcon, ListChecksIcon, TrendDownIcon, TrendUpIcon, WarningIcon } from '@phosphor-icons/react'
import type { Icon } from '@phosphor-icons/react'
import type { BenchmarkRun, BenchmarkRunDetail, BenchmarkSummary, MeasuredQuestion, Wiki } from '../../../api'
import { wikiRunActive } from '../../../api'
import { formatDate, formatDateTimeShort, useI18n } from '../../../i18n'
import type { Messages } from '../../../i18n'
import { BenchmarkAnswers } from './BenchmarkAnswers'
import { BenchmarkChart } from './BenchmarkChart'
import { compareRuns, formatChange, formatCost, formatFacts, formatMeasure, formatShare, minQuestions } from './benchmarkMeasures'
import { IconLine } from './IconLine'
import { measureIcons } from './measureIcons'

const verdictIcons: Record<BenchmarkSummary['verdict'], Icon> = { faster: LightningIcon, slower: HourglassMediumIcon, less_accurate: WarningIcon, unclear: EqualsIcon }

/** The benchmark on screen, then the list of the last ones. */
export function BenchmarkResults({ wiki, runs, detail, previous, onShow }: {
  wiki: Wiki; runs: BenchmarkRun[]; detail: BenchmarkRunDetail | null; previous: BenchmarkRunDetail | null; onShow: (runId: number) => void
}) {
  const { t } = useI18n()
  const [opened, setOpened] = useState<MeasuredQuestion | null>(null)
  // How the last one ended is no news while another is in progress.
  const last = wikiRunActive(runs[0]) ? undefined : runs[0]
  const measured = runs.filter(run => run.summary && !wikiRunActive(run))
  return <>
    {last && !last.summary && <p role="status" ><IconLine icon={WarningIcon}>{unmeasured(t, last)}</IconLine></p>}
    {detail?.run.summary && <Measured wiki={wiki} run={detail.run} summary={detail.run.summary} questions={detail.questions} previous={previous} onOpen={setOpened} />}
    {!detail && measured.length > 0 && <p role="status" className="text-sm text-muted">{t.benchmark.loading}</p>}
    {measured.length > 1 && <History runs={measured} shown={detail?.run.id} onShow={onShow} />}
    {opened && <BenchmarkAnswers question={opened} onClose={() => setOpened(null)} />}
  </>
}

function unmeasured(t: Messages, run: BenchmarkRun) {
  if (run.hiddenQuestions > 0) return t.benchmark.allHidden
  return stopped(t, run) ?? run.error ?? t.benchmark.failed
}

/** Where a benchmark that did not finish stopped, and the limit that stopped it. */
function stopped(t: Messages, { status, stopReason, completed, total }: BenchmarkRun) {
  if (!stopReason && status !== 'cancelled') return null
  return `${t.benchmark.cancelled(completed, total)}${stopReason ? ` (${t.benchmark.stopped[stopReason]})` : ''}`
}

function Measured({ wiki, run, summary, questions, previous, onOpen }: {
  wiki: Wiki; run: BenchmarkRun; summary: BenchmarkSummary; questions: MeasuredQuestion[]; previous: BenchmarkRunDetail | null; onOpen: (question: MeasuredQuestion) => void
}) {
  const { t } = useI18n()
  const b = t.benchmark
  const { without, with: graph } = summary
  const date = run.finishedUtc ?? run.createdUtc
  const Verdict = verdictIcons[summary.verdict]
  const notes: [Icon, string | null | false][] = [
    [HandPalmIcon, stopped(t, run)], [WarningIcon, run.status === 'failed' && run.error], [EyeSlashIcon, run.hiddenQuestions > 0 && b.hidden(run.hiddenQuestions)],
    [ArrowsClockwiseIcon, !!wiki.refreshedUtc && wiki.refreshedUtc > date && b.outdated],
  ]
  return <section aria-label={b.results} className="space-y-6">
    <div className="space-y-2.5">
      <p className="flex items-start gap-2.5 text-[22px] leading-tight font-semibold tracking-tight sm:text-[27px]"><Verdict weight="fill" className="mt-[0.1em] size-[1em] shrink-0" aria-hidden />
        {summary.verdict === 'unclear' && summary.questions < minQuestions ? b.tooFew(minQuestions) : b.verdicts[summary.verdict]}</p>
      <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm leading-6 text-muted">
        <IconLine icon={TrendUpIcon}>{b.faster(summary.faster)}</IconLine><IconLine icon={TrendDownIcon}>{b.slower(summary.slower)}</IconLine>
        <IconLine icon={EqualsIcon}>{b.same(summary.questions - summary.faster - summary.slower)}</IconLine><IconLine icon={CalendarBlankIcon}>{formatDateTimeShort(date)}</IconLine>
        {notes.map(([icon, note]) => note && <IconLine key={note} icon={icon} className="text-ink">{note}</IconLine>)}
      </p>
    </div>
    <dl className="grid grid-cols-2 border-y border-line lg:grid-cols-4">
      <Figure icon={measureIcons.time} label={b.measures.time} value={formatChange(without.durationMs, graph.durationMs)} detail={[formatMeasure('time', without.durationMs), formatMeasure('time', graph.durationMs)]} />
      <Figure icon={measureIcons.searches} label={b.measures.searches} value={formatChange(without.toolCalls, graph.toolCalls)} detail={[formatMeasure('searches', without.toolCalls), formatMeasure('searches', graph.toolCalls)]} />
      <Figure icon={CheckCircleIcon} label={b.factsFound} value={formatShare(graph.foundFacts, summary.expectedFacts)} detail={[formatShare(without.foundFacts, summary.expectedFacts), formatShare(graph.foundFacts, summary.expectedFacts)]} />
      <Figure icon={measureIcons.cost} label={b.measures.cost} value={formatChange(without.meanCostUsd, graph.meanCostUsd)} detail={[formatCost(without.meanCostUsd), formatCost(graph.meanCostUsd)]} />
    </dl>
    {previous && <Since previous={previous} questions={questions} />}
    <BenchmarkChart questions={questions} onOpen={onOpen} />
  </section>
}

/** How the time with the graph moved since the benchmark before, on the questions both asked. */
function Since({ previous, questions }: { previous: BenchmarkRunDetail; questions: MeasuredQuestion[] }) {
  const { t } = useI18n()
  const compared = compareRuns(previous.questions, questions)
  if (!compared) return null
  return <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm leading-6 text-muted">
    <IconLine icon={ClockCounterClockwiseIcon}>{t.benchmark.since(formatDate(previous.run.finishedUtc ?? previous.run.createdUtc))}</IconLine>
    <IconLine icon={measureIcons.time} className="text-ink">{t.benchmark.withGraphTime(`${formatMeasure('time', compared.before)} → ${formatMeasure('time', compared.after)}`)}</IconLine>
    <IconLine icon={ListChecksIcon}>{t.benchmark.common(compared.questions)}</IconLine>
  </p>
}

/** One measure: its change, then its value without and with the graph. */
function Figure({ icon, label, value, detail }: { icon: Icon; label: string; value: string; detail: [string, string] }) {
  return <div className="py-3.5 pr-4 max-lg:[&:nth-child(n+3)]:border-t max-lg:[&:nth-child(n+3)]:border-line lg:[&+&]:border-l lg:[&+&]:border-line lg:[&+&]:pl-5">
    <dt className="text-sm text-muted"><IconLine icon={icon}>{label}</IconLine></dt>
    <dd className="text-2xl leading-9 font-semibold tracking-tight tabular-nums">{value}</dd>
    <dd className="text-[13px] text-muted tabular-nums">{detail.join(' → ')}</dd>
  </div>
}

function History({ runs, shown, onShow }: { runs: BenchmarkRun[]; shown?: number; onShow: (runId: number) => void }) {
  const { t } = useI18n()
  const b = t.benchmark
  const head = 'py-2.5 pr-5 text-right font-medium whitespace-nowrap text-muted first:text-left last:pr-0'
  const cell = 'py-1 pr-5 text-right whitespace-nowrap last:pr-0'
  return <section aria-label={b.history} className="space-y-1 pt-4">
    <h3 className="text-lg font-semibold tracking-tight"><IconLine icon={ClockCounterClockwiseIcon}>{b.history}</IconLine></h3>
    <div className="overflow-x-auto"><table className="w-full text-sm tabular-nums">
      <thead><tr className="border-b border-line">{[b.date, b.without, b.with, b.factsFound, b.cost].map(label => <th key={label} scope="col" className={head}>{label}</th>)}</tr></thead>
      <tbody>{runs.map(run => <tr key={run.id} className="border-b border-line">
        <td className="py-1 pr-5 whitespace-nowrap"><button type="button" aria-pressed={run.id === shown} onClick={() => onShow(run.id)}
          className={`min-h-11 underline-offset-4 hover:underline ${run.id === shown ? 'font-semibold' : 'underline decoration-line'}`}>{formatDate(run.finishedUtc ?? run.createdUtc)}</button></td>
        <td className={cell}>{formatMeasure('time', run.summary!.without.durationMs)}</td>
        <td className={cell}>{formatMeasure('time', run.summary!.with.durationMs)}</td>
        <td className={cell}>{formatFacts(run.summary!.without.foundFacts, run.summary!.with.foundFacts, run.summary!.expectedFacts)}</td>
        <td className={cell}>{formatCost(run.costUsd)}</td>
      </tr>)}</tbody>
    </table></div>
  </section>
}
