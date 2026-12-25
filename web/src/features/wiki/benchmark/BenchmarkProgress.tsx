import { CheckCircleIcon, CloudCheckIcon, CoinsIcon } from '@phosphor-icons/react'
import type { BenchmarkRun, BenchmarkRunDetail } from '../../../api'
import { useI18n } from '../../../i18n'
import { formatCost, formatMeasure } from './benchmarkMeasures'
import { IconLine } from './IconLine'

/** A benchmark in progress, with the questions it has already measured. */
export function BenchmarkProgress({ run: listed, detail, building }: { run: BenchmarkRun; detail: BenchmarkRunDetail | null; building: boolean }) {
  const { t } = useI18n()
  const run = detail?.run ?? listed
  let title = t.benchmark.question(Math.min(run.completed + 1, run.total), run.total)
  if (run.status === 'queued') title = building ? t.benchmark.waitingForBuild : t.benchmark.waiting
  else if (run.total === 0) title = t.benchmark.writing
  return <section aria-label={t.benchmark.inProgress} className="space-y-3 border-b border-line pb-6">
    <h3 role="status" className="text-lg font-semibold tracking-tight">{title}</h3>
    <div role="progressbar" aria-label={t.benchmark.inProgress} aria-valuemin={0} aria-valuemax={Math.max(1, run.total)} aria-valuenow={run.completed} className="h-2 max-w-2xl overflow-hidden rounded-full bg-subtle">
      <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${100 * run.completed / Math.max(1, run.total)}%` }} />
    </div>
    <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm leading-6 text-muted">
      {run.costUsd > 0 && <IconLine icon={CoinsIcon}>{formatCost(run.costUsd)}</IconLine>}
      <IconLine icon={CloudCheckIcon}>{t.benchmark.continues}</IconLine>
    </p>
    {!!detail?.questions.length && <ol className="divide-y divide-line">{detail.questions.map(question =>
      <li key={question.position} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
        <CheckCircleIcon size={18} className="shrink-0 text-muted" aria-hidden />
        <span className="min-w-0 flex-1 basis-60 break-words">{question.text}</span>
        <span className="pl-[30px] text-muted tabular-nums sm:pl-0">{formatMeasure('time', question.withoutGraph.durationMs)} → {formatMeasure('time', question.withGraph.durationMs)}</span>
      </li>)}</ol>}
  </section>
}
