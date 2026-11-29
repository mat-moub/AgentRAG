import { useEffect, useState } from 'react'
import { ArrowRightIcon, CheckCircleIcon, CircleIcon } from '@phosphor-icons/react'
import type { WikiRun } from '../../api'
import { ProgressRing } from '../../components/ProgressRing'
import { useI18n } from '../../i18n'
import { formatDuration } from '../documents/ingestionTiming'
import { estimateWikiStage, secondsSince, serverOffset, wikiModeLabel, wikiRunPercent, wikiRunStages, wikiStageCount, wikiStageLabel } from './wikiProgress'

/**
 * Progress of an active wiki run: where it is, how far its current stage has got, the time that stage still needs
 * at its pace so far, and the stages left. Counts and estimates come from the server and tick every second here.
 */
export function WikiRunProgress({ run }: { run: WikiRun }) {
  const { t } = useI18n()
  // Ticks every second on the server's clock: each version of the run gives the offset of the browser's clock.
  const [clock, setClock] = useState<number | null>(null)
  useEffect(() => {
    const offset = serverOffset(run, Date.now())
    const tick = () => setClock(Date.now() + offset)
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [run])

  const server = clock ?? (run.now ? Date.parse(run.now) : 0)
  const queued = run.stage === 'queued'
  const steps = wikiRunStages(run.mode)
  const current = steps.indexOf(run.stage)
  const count = wikiStageCount(run)
  const estimate = estimateWikiStage(run, server)
  // Time already spent counts whole seconds, like a clock: rounding up would show 41s a millisecond after 40s.
  const whole = (seconds: number | null) => seconds === null ? null : Math.floor(seconds)
  const elapsed = whole(secondsSince(run.startedUtc, server))
  const inStage = whole(secondsSince(run.stageStartedUtc, server))
  const timing = queued ? t.wiki.runsOneAtATime
    : estimate !== null ? t.wiki.leftForStep(formatDuration(estimate))
      : count ? t.wiki.estimatingStep
        : inStage !== null ? t.wiki.inStep(formatDuration(inStage)) : null

  return <section className="w-full space-y-5" aria-label={t.wiki.runProgress}>
    <div className="flex flex-col items-center gap-5 min-[400px]:flex-row">
      <ProgressRing percent={wikiRunPercent(run)} label={t.wiki.runProgress} />
      <div className="min-w-0 flex-1 space-y-1.5 self-stretch text-sm leading-6 min-[400px]:self-auto">
        <p role="status" className="font-semibold">
          {wikiModeLabel(run.mode)}: {queued ? t.wiki.waitingWorker : wikiStageLabel(run.stage)}
        </p>
        {count && <p className="tabular-nums text-muted">{count}</p>}
        {timing && <p className="tabular-nums text-muted">{timing}</p>}
        {!queued && <p className="text-xs tabular-nums text-muted">
          {elapsed !== null && t.wiki.elapsed(formatDuration(elapsed))}
          {current >= 0 && `${elapsed !== null ? ' · ' : ''}${t.wiki.stepOf(current + 1, steps.length)}`}
        </p>}
      </div>
    </div>
    {!queued && <ol aria-label={t.wiki.runSteps} className="flex flex-wrap items-center gap-x-2 gap-y-2 border-t border-line pt-4 text-xs sm:text-sm">
      {steps.map((step, index) => {
        const done = current > index
        const active = current === index
        return <li key={step} className="flex items-center gap-2">
          {index > 0 && <ArrowRightIcon size={14} className="text-muted" aria-hidden />}
          <span aria-current={active ? 'step' : undefined}
            className={`flex items-center gap-1.5 ${active ? 'font-semibold' : done ? 'text-accent' : 'text-muted'}`}>
            {done ? <CheckCircleIcon size={17} weight="fill" aria-hidden /> : <CircleIcon size={17} weight={active ? 'bold' : 'regular'} aria-hidden />}
            {wikiStageLabel(step)}
            {done && <span className="sr-only">{t.wiki.done}</span>}
          </span>
        </li>
      })}
    </ol>}
    <p className="text-xs leading-5 text-muted">{t.wiki.continuesOnServer}</p>
  </section>
}
