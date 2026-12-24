import { CaretDownIcon } from '@phosphor-icons/react'
import { Notice } from '../../components/ui'
import type { WikiRun, WikiRunStats } from '../../api'
import { formatDateTime, formatNumber, messages, useI18n } from '../../i18n'
import { formatDuration } from '../documents/ingestionTiming'
import { secondsSince, wikiModeLabel, wikiRunStages, wikiStageLabel } from './wikiProgress'

const linkLine = (stats: WikiRunStats) =>
  messages().wiki.linkStats(stats.pages ?? 0, stats.links ?? 0, stats.implementationLinks ?? 0, stats.pagesLinkedToCode ?? 0)
const pageLine = (stats: WikiRunStats) =>
  messages().wiki.pagesStats(stats.pagesCreated ?? 0, stats.pagesUpdated ?? 0, stats.pagesRemoved ?? 0)
const sourceLine = (stats: WikiRunStats) =>
  messages().wiki.sourcesStats(stats.sourcesAdded ?? 0, stats.sourcesChanged ?? 0, stats.sourcesRemoved ?? 0, stats.sourcesExcluded ?? 0, stats.sourcesFailed ?? 0)

/**
 * One line on the state of the wiki (`facts`), which unfolds what its last run did (`run`, null while one is active).
 * A refresh that went well says no more than its date, already in the facts; a link check, a run that failed or was
 * cancelled and broken links are told below.
 */
export function WikiRunSummary({ run, facts }: { run: WikiRun | null; facts: string }) {
  const { t } = useI18n()
  const stats = run?.stats
  const told = !!run && (run.mode === 'lint' || run.status !== 'completed')
  return <div className="space-y-1 text-sm leading-6">
    {run && stats ? <details className="group text-muted">
      <summary className="flex min-h-8 w-fit cursor-pointer list-none flex-wrap items-center gap-x-2 rounded-control [&::-webkit-details-marker]:hidden">
        {facts}
        <span className="inline-flex items-center gap-1 underline decoration-line underline-offset-4 group-hover:text-ink">{t.wiki.runDetails}<CaretDownIcon size={12} aria-hidden className="transition-transform group-open:rotate-180 motion-reduce:transition-none" /></span>
      </summary>
      <div className="mt-1 mb-2 max-w-3xl space-y-1 border-l-2 border-line pl-3">
        {!told && <RunEnd run={run} />}
        <RunDetails mode={run.mode} stats={stats} />
      </div>
    </details> : <p className="text-muted">{facts}</p>}
    {run && told && <RunEnd run={run} />}
    {run?.error && <Notice>{run.error}</Notice>}
    {!!stats?.brokenLinks && <p className="text-danger">{t.wiki.brokenLinks(stats.brokenLinks)}</p>}
  </div>
}

/** How the run ended and what it changed. */
function RunEnd({ run: { mode, status, stats, startedUtc, finishedUtc } }: { run: WikiRun }) {
  const { t } = useI18n()
  const took = finishedUtc ? secondsSince(startedUtc, Date.parse(finishedUtc)) : null
  return <p className="text-ink">{t.wiki.runEnded(wikiModeLabel(mode), status, finishedUtc ? formatDateTime(finishedUtc) : null, took !== null && took >= 1 ? formatDuration(took) : null)}
    {stats && <span className="text-muted"> {mode === 'lint' ? linkLine(stats) : pageLine(stats)}</span>}</p>
}

function RunDetails({ mode, stats }: { mode: WikiRun['mode']; stats: WikiRunStats }) {
  const { t } = useI18n()
  const seconds = stats.stageSeconds ?? {}
  const stages = wikiRunStages(mode).filter(stage => (seconds[stage] ?? 0) >= 1)
  const { inputTokens = 0, outputTokens = 0 } = stats
  return <>
    {stages.length > 0 && <p>{t.wiki.timePerStep(stages.map(stage => `${wikiStageLabel(stage)} ${formatDuration(seconds[stage])}`).join(' · '))}</p>}
    {mode !== 'lint' && <><p>{sourceLine(stats)}</p><p>{linkLine(stats)}</p></>}
    {!!stats.codeLinks && <p>{t.wiki.codeLinks(stats.codeLinks)}</p>}
    {!!stats.unresolvedCitations && <p>{t.wiki.unresolvedCitations(stats.unresolvedCitations)}</p>}
    {!!stats.withoutImplementation?.length && <p>{t.wiki.withoutImplementation(stats.withoutImplementation.join(', '))}</p>}
    {!!stats.orphanPages?.length && <p>{t.wiki.orphanPages(stats.orphanPages.join(', '))}</p>}
    {inputTokens + outputTokens > 0 && <p>{t.wiki.modelUsage(formatNumber(inputTokens), formatNumber(outputTokens))}</p>}
  </>
}
