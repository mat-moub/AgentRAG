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
 * What a finished run did: one line on how it ended and what it changed, a broken-link warning when there is one, and
 * the rest (timings, sources, link checks, model usage) folded behind a disclosure, so the wiki itself stays in view.
 */
export function WikiRunSummary({ run }: { run: WikiRun }) {
  const { t } = useI18n()
  const { stats, mode } = run
  const took = run.finishedUtc ? secondsSince(run.startedUtc, Date.parse(run.finishedUtc)) : null
  return <div className="space-y-1 text-sm leading-6">
    <p>{t.wiki.runEnded(wikiModeLabel(mode), run.status, run.finishedUtc ? formatDateTime(run.finishedUtc) : null, took !== null && took >= 1 ? formatDuration(took) : null)}
      {stats && <span className="text-muted"> {mode === 'lint' ? linkLine(stats) : pageLine(stats)}</span>}</p>
    {run.error && <Notice>{run.error}</Notice>}
    {!!stats?.brokenLinks && <p className="text-danger">{t.wiki.brokenLinks(stats.brokenLinks)}</p>}
    {stats && <details className="text-muted">
      <summary className="w-fit cursor-pointer rounded-control underline decoration-line underline-offset-4 hover:text-ink">{t.wiki.runDetails}</summary>
      <RunDetails mode={mode} stats={stats} />
    </details>}
  </div>
}

function RunDetails({ mode, stats }: { mode: WikiRun['mode']; stats: WikiRunStats }) {
  const { t } = useI18n()
  const seconds = stats.stageSeconds ?? {}
  const stages = wikiRunStages(mode).filter(stage => (seconds[stage] ?? 0) >= 1)
  const { inputTokens = 0, outputTokens = 0 } = stats
  return <div className="mt-2 max-w-3xl space-y-1 border-l-2 border-line pl-3">
    {stages.length > 0 && <p>{t.wiki.timePerStep(stages.map(stage => `${wikiStageLabel(stage)} ${formatDuration(seconds[stage])}`).join(' · '))}</p>}
    {mode !== 'lint' && <><p>{sourceLine(stats)}</p><p>{linkLine(stats)}</p></>}
    {!!stats.codeLinks && <p>{t.wiki.codeLinks(stats.codeLinks)}</p>}
    {!!stats.unresolvedCitations && <p>{t.wiki.unresolvedCitations(stats.unresolvedCitations)}</p>}
    {!!stats.withoutImplementation?.length && <p>{t.wiki.withoutImplementation(stats.withoutImplementation.join(', '))}</p>}
    {!!stats.orphanPages?.length && <p>{t.wiki.orphanPages(stats.orphanPages.join(', '))}</p>}
    {inputTokens + outputTokens > 0 && <p>{t.wiki.modelUsage(formatNumber(inputTokens), formatNumber(outputTokens))}</p>}
  </div>
}
