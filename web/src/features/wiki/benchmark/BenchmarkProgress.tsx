import { useEffect, useState } from 'react'
import { CheckCircleIcon, CircleIcon, CircleNotchIcon, CloudCheckIcon, CoinsIcon, HourglassMediumIcon } from '@phosphor-icons/react'
import type { BenchmarkLive, BenchmarkRun, BenchmarkRunDetail } from '../../../api'
import { useI18n } from '../../../i18n'
import { formatDuration } from '../../documents/ingestionTiming'
import { formatCost, formatMeasure } from './benchmarkMeasures'
import { IconLine } from './IconLine'

/** A benchmark in progress: how far it has got, the question it is at and those it has already measured. */
export function BenchmarkProgress({ run: listed, detail, building }: { run: BenchmarkRun; detail: BenchmarkRunDetail | null; building: boolean }) {
  const { t } = useI18n()
  const run = detail?.run ?? listed
  const live = run.status === 'running' ? detail?.live : null
  let title = t.benchmark.question(Math.min(run.completed + 1, run.total), run.total)
  if (run.status === 'queued') title = building ? t.benchmark.waitingForBuild : t.benchmark.waiting
  else if (run.total === 0) title = t.benchmark.writing
  // Each stage of the question in progress moves the bar too.
  const percent = 100 * (run.completed + (live ? live.current / live.stages.length : 0)) / Math.max(1, run.total)
  return <section aria-label={t.benchmark.inProgress} className="space-y-3 border-b border-line pb-6">
    <h3 role="status" className="flex items-center gap-2.5 text-lg font-semibold tracking-tight">
      {run.status === 'running' && <CircleNotchIcon size={20} className="shrink-0 text-accent motion-safe:animate-spin" aria-hidden />}{title}
    </h3>
    <div role="progressbar" aria-label={t.benchmark.inProgress} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)} className="h-2 max-w-2xl overflow-hidden rounded-full bg-subtle">
      <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${percent}%` }} />
    </div>
    <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm leading-6 text-muted">
      {run.costUsd > 0 && <IconLine icon={CoinsIcon}>{formatCost(run.costUsd)}</IconLine>}
      <IconLine icon={CloudCheckIcon}>{t.benchmark.continues}</IconLine>
    </p>
    {live && <Current live={live} />}
    {!!detail?.questions.length && <ol className="divide-y divide-line">{detail.questions.map(question =>
      <li key={question.position} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
        <CheckCircleIcon size={18} className="shrink-0 text-muted" aria-hidden />
        <span className="min-w-0 flex-1 basis-60 break-words">{question.text}</span>
        <span className="pl-[30px] text-muted tabular-nums sm:pl-0">{formatMeasure('time', question.withoutGraph.durationMs)} → {formatMeasure('time', question.withGraph.durationMs)}</span>
      </li>)}</ol>}
  </section>
}

/** The question in progress and its stages. */
function Current({ live }: { live: BenchmarkLive }) {
  const { t } = useI18n()
  const passed = useSecondsSince(live)
  return <div className="max-w-2xl space-y-2.5 rounded-md border border-line p-4 text-sm">
    {live.question && <p className="font-medium break-words">{live.question}</p>}
    <ol className="space-y-1.5">{live.stages.map((stage, index) => {
      const active = index === live.current
      const done = index < live.current
      return <li key={stage} aria-current={active ? 'step' : undefined} className={`flex items-center gap-2 ${active ? 'font-semibold' : 'text-muted'}`}>
        {active ? <CircleNotchIcon size={17} className="shrink-0 text-accent motion-safe:animate-spin" aria-hidden />
          : done ? <CheckCircleIcon size={17} weight="fill" className="shrink-0 text-accent" aria-hidden /> : <CircleIcon size={17} className="shrink-0" aria-hidden />}
        <span>{t.benchmark.stages[stage]}{done && <span className="sr-only">{t.wiki.done}</span>}</span>
        {active && <span className="ml-auto text-right font-normal text-muted tabular-nums">
          {live.searches > 0 && `${t.benchmark.searchesDone(live.searches)} · `}{formatDuration(live.elapsedSeconds + passed)}</span>}
      </li>
    })}</ol>
    {live.waitSeconds !== null && <p className="tabular-nums"><IconLine icon={HourglassMediumIcon}>{t.benchmark.saturated(formatDuration(Math.max(0, live.waitSeconds - passed)))}</IconLine></p>}
  </div>
}

/** Whole seconds since the server described the question, so that times move between two looks. */
function useSecondsSince(live: BenchmarkLive) {
  const [passed, setPassed] = useState({ live, seconds: 0 })
  useEffect(() => {
    const received = Date.now()
    const timer = window.setInterval(() => setPassed({ live, seconds: Math.floor((Date.now() - received) / 1000) }), 1000)
    return () => window.clearInterval(timer)
  }, [live])
  return passed.live === live ? passed.seconds : 0
}
