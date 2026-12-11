import { Suspense, lazy, useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowLeftIcon, ArrowsClockwiseIcon, LinkBreakIcon, WrenchIcon } from '@phosphor-icons/react'
import { Button, Dialog, Notice } from '../../components/ui'
import * as api from '../../api'
import { formatDateTime, formatNumber, useI18n } from '../../i18n'
import { formatDuration } from '../documents/ingestionTiming'
import { WikiBrowser } from './WikiBrowser'
import { WikiIntro } from './WikiIntro'
import { secondsSince, wikiModeLabel, wikiRunStages, wikiStageLabel } from './wikiProgress'
import { WikiPage } from './WikiPage'
import { WikiRunProgress } from './WikiRunProgress'

const wideQuery = '(min-width: 1024px)'
/** True on screens wide enough for the page's side panel (the lg breakpoint). */
function useWideScreen() {
  return useSyncExternalStore(
    notify => { const media = window.matchMedia?.(wideQuery); media?.addEventListener('change', notify); return () => media?.removeEventListener('change', notify) },
    () => window.matchMedia?.(wideQuery).matches ?? false,
    () => false)
}

const WikiGraph = lazy(() => import('./WikiGraph').then(module => ({ default: module.WikiGraph })))


/**
 * What a finished run did: one line on how it ended and what it changed, a broken-link warning when there is one, and
 * the rest (timings, sources, link checks, model usage) folded behind a disclosure, so the wiki itself stays in view.
 */
function RunSummary({ run }: { run: api.WikiRun }) {
  const { t } = useI18n()
  const stats = run.stats
  const tokens = (stats?.inputTokens ?? 0) + (stats?.outputTokens ?? 0)
  const took = run.finishedUtc ? secondsSince(run.startedUtc, Date.parse(run.finishedUtc)) : null
  const stages = wikiRunStages(run.mode).filter(stage => (stats?.stageSeconds?.[stage] ?? 0) >= 1)
  const headline = !stats ? null : run.mode === 'lint'
    ? t.wiki.linkStats(stats.pages ?? 0, stats.links ?? 0, stats.implementationLinks ?? 0, stats.pagesLinkedToCode ?? 0)
    : t.wiki.pagesStats(stats.pagesCreated ?? 0, stats.pagesUpdated ?? 0, stats.pagesRemoved ?? 0, stats.pagesFailed ?? 0)
  return <div className="space-y-1 text-sm leading-6">
    <p>{t.wiki.runEnded(wikiModeLabel(run.mode), run.status, run.finishedUtc ? formatDateTime(run.finishedUtc) : null, took !== null && took >= 1 ? formatDuration(took) : null)}
      {headline && <span className="text-muted"> {headline}</span>}</p>
    {run.error && <Notice>{run.error}</Notice>}
    {!!stats?.brokenLinks && <p className="text-danger">{t.wiki.brokenLinks(stats.brokenLinks)}</p>}
    {(stats || stages.length > 0) && <details className="text-muted">
      <summary className="w-fit cursor-pointer rounded-control underline decoration-line underline-offset-4 hover:text-ink">{t.wiki.runDetails}</summary>
      <div className="mt-2 max-w-3xl space-y-1 border-l-2 border-line pl-3">
        {stages.length > 0 && <p>{t.wiki.timePerStep(stages.map(stage => `${wikiStageLabel(stage)} ${formatDuration(stats!.stageSeconds![stage])}`).join(' · '))}</p>}
        {stats && <>
          {run.mode !== 'lint' && <p>{t.wiki.sourcesStats(stats.sourcesAdded ?? 0, stats.sourcesChanged ?? 0, stats.sourcesRemoved ?? 0, stats.sourcesExcluded ?? 0, stats.sourcesFailed ?? 0)}</p>}
          {run.mode !== 'lint' && <p>{t.wiki.linkStats(stats.pages ?? 0, stats.links ?? 0, stats.implementationLinks ?? 0, stats.pagesLinkedToCode ?? 0)}</p>}
          {!!stats.unresolvedCitations && <p>{t.wiki.unresolvedCitations(stats.unresolvedCitations)}</p>}
          {!!stats.withoutImplementation?.length && <p>{t.wiki.withoutImplementation(stats.withoutImplementation.join(', '))}</p>}
          {!!stats.orphanPages?.length && <p>{t.wiki.orphanPages(stats.orphanPages.join(', '))}</p>}
          {tokens > 0 && <p>{t.wiki.modelUsage(formatNumber(stats.inputTokens ?? 0), formatNumber(stats.outputTokens ?? 0))}</p>}
        </>}
      </div>
    </details>}
  </div>
}

/** The wiki of one folder: its status, the background run that refreshes it, and tabs to browse, read and map its pages. */
export function WikiHome({ folder, onOpenDocument }: { folder: api.Folder; onOpenDocument: (documentId: number) => boolean }) {
  const { t } = useI18n()
  const [wiki, setWiki] = useState<api.Wiki | null | undefined>(undefined)
  const [status, setStatus] = useState<api.WikiStatus | null>(null)
  const [run, setRun] = useState<api.WikiRun | null>(null)
  const [error, setError] = useState('')
  const nextRefreshId = useId()
  const [busy, setBusy] = useState(false)
  const [rebuilding, setRebuilding] = useState(false)
  const [attempt, setAttempt] = useState(0)
  // Arriving on a wiki opens its overview page (slug index, written by every build); the map is one click away.
  const [tab, setTab] = useState<'map' | 'page'>('page')
  const [slug, setSlug] = useState('index')
  const [center, setCenter] = useState<string | null>(null)
  const loaded = useRef(0)
  const wide = useWideScreen()

  const wikiId = wiki?.id
  const reload = useCallback(async (signal?: AbortSignal) => {
    const ticket = ++loaded.current
    try {
      const wikis = (await api.listWikis(signal)) ?? []
      if (signal?.aborted || ticket !== loaded.current) return
      const found = wikis.find(item => item.folderId === folder.id) ?? null
      setWiki(found)
      setRun(found?.lastRun ?? null)
      setStatus(found ? await api.getWikiStatus(found.id, signal) : null)
      setError('')
    } catch (e) { if (!signal?.aborted) { setError(api.errorMessage(e)); setWiki(current => current === undefined ? null : current) } }
  }, [folder.id])
  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => { void reload(controller.signal) }, 0)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [reload])

  // The run goes on server-side whatever happens here: attach to it whenever one is active, and detach when the view goes away.
  const activeRunId = api.wikiRunActive(run) ? run?.id : undefined
  useEffect(() => {
    if (wikiId === undefined || activeRunId === undefined) return
    const controller = new AbortController()
    api.watchWikiRun(wikiId, activeRunId, event => { if (!controller.signal.aborted && event.run) setRun(event.run) }, controller.signal)
      .catch(e => { if (!controller.signal.aborted) setError(api.errorMessage(e)) })
      .finally(() => { if (!controller.signal.aborted) void reload() })
    return () => controller.abort()
  }, [wikiId, activeRunId, attempt, reload])

  // Creating a wiki also starts its first build: an empty wiki is of no use to anyone.
  async function create(language: string) {
    setBusy(true); setError('')
    try {
      const created = await api.createWiki(folder.id, language.trim() || undefined)
      setWiki(created)
      setRun(await api.startWikiRun(created.id, 'incremental'))
    }
    catch (e) {
      const message = api.errorStatus(e) === 409 ? t.wiki.alreadyExists : api.errorMessage(e)
      // Reloading clears the errors of loading; the refusal is shown once the wiki is up to date.
      await reload()
      setError(message)
    }
    finally { setBusy(false) }
  }
  async function start(mode: api.WikiRunMode) {
    if (!wiki) return
    setBusy(true); setError('')
    try { setRun(await api.startWikiRun(wiki.id, mode)) }
    catch (e) {
      const retry = api.errorCode(e) === 'wiki_refresh_limit' ? api.errorRetryAfter(e) : undefined
      const message = api.errorStatus(e) === 409 ? t.wiki.alreadyRefreshing : retry ? t.wiki.nextRefresh(formatDateTime(retry)) : api.errorMessage(e)
      await reload()
      setError(message)
    }
    finally { setBusy(false); setRebuilding(false) }
  }
  async function cancel() {
    if (!wiki || !run) return
    setBusy(true); setError('')
    try { setRun(await api.cancelWikiRun(wiki.id, run.id)) }
    catch (e) { setError(api.errorMessage(e)) }
    finally { setBusy(false) }
  }

  const open = (next: string) => { setSlug(next); setTab('page') }
  const active = api.wikiRunActive(run)
  const version = wiki?.refreshedUtc ?? null
  const progress = run && active ? <WikiRunProgress run={run} /> : null

  if (wiki === undefined) return <p role="status" className="p-5 text-sm text-muted sm:px-10">{t.wiki.loading}</p>
  const last = run && !active ? run : null
  // No wiki, or one that was never built: explain what a wiki is for and offer to create or build it.
  const neverBuilt = wiki !== null && !wiki.refreshedUtc && (status?.pages ?? wiki.pages) === 0 && !active
  if (wiki === null || neverBuilt)
    return <WikiIntro folder={folder} wiki={wiki} busy={busy} error={error}
      onCreate={next => void create(next)} onBuild={() => void start('incremental')} />

  // A small map of the page's neighbourhood: above the page on narrow screens, square in the side panel on wide ones.
  const pageGraph = <Suspense fallback={<p role="status" className="text-sm text-muted">{t.wiki.loadingGraph}</p>}>
    <WikiGraph compact wikiId={wiki.id} version={version} center={slug} onCenterChange={() => {}} onOpenPage={open} />
  </Suspense>
  return <div className="min-h-0 flex-1 animate-enter overflow-y-auto">
    <div className="mx-auto w-full max-w-6xl space-y-6 px-5 py-6 sm:px-10">
      <header className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 className="font-display text-3xl leading-tight">{t.wiki.title(wiki.folder)}</h2>
            <p className="mt-1 text-sm text-muted">{t.wiki.pages(status?.pages ?? wiki.pages)}{status ? t.wiki.status(status.stalePages, status.pendingSources, status.excludedSources) : ''} · {wiki.refreshedUtc ? t.wiki.refreshed(formatDateTime(wiki.refreshedUtc)) : t.wiki.neverRefreshed}</p></div>
          {wiki.canRefresh && <div className="flex flex-wrap gap-2">
            <Button busy={busy && !active} disabled={active || !!wiki.nextRefreshUtc} aria-describedby={wiki.nextRefreshUtc ? nextRefreshId : undefined} onClick={() => void start('incremental')}><ArrowsClockwiseIcon size={18} aria-hidden />{t.wiki.refresh}</Button>
            <Button variant="secondary" disabled={active || busy || !!wiki.nextRefreshUtc} aria-describedby={wiki.nextRefreshUtc ? nextRefreshId : undefined} onClick={() => setRebuilding(true)}><WrenchIcon size={18} aria-hidden />{t.wiki.rebuild}</Button>
            <Button variant="secondary" disabled={active || busy} onClick={() => void start('lint')}><LinkBreakIcon size={18} aria-hidden />{t.wiki.checkLinks}</Button>
          </div>}
        </div>
        {wiki.canRefresh && wiki.nextRefreshUtc && !active && <p id={nextRefreshId} className="text-sm text-muted">{t.wiki.nextRefresh(formatDateTime(wiki.nextRefreshUtc))}</p>}
        {error && <Notice>{error}{active && <> <button type="button" className="underline underline-offset-4" onClick={() => { setError(''); setAttempt(value => value + 1) }}>{t.wiki.reconnect}</button></>}</Notice>}
        {progress && <div className="flex max-w-3xl flex-col items-start gap-3">{progress}{wiki.canRefresh && <Button variant="secondary" busy={busy} onClick={() => void cancel()}>{t.wiki.cancelRun}</Button>}</div>}
        {last && <RunSummary run={last} />}
      </header>
      <nav aria-label={t.wiki.sections} className="flex gap-1 border-b border-line pb-2">
        <Button variant={tab === 'map' ? 'primary' : 'ghost'} aria-pressed={tab === 'map'} onClick={() => setTab('map')}>{t.wiki.map}</Button>
        <Button variant={tab === 'page' ? 'primary' : 'ghost'} aria-pressed={tab === 'page'} onClick={() => setTab('page')}>{t.wiki.page}</Button>
      </nav>
      {tab === 'map' && <div className="space-y-8">
        <Suspense fallback={<p role="status" className="text-sm text-muted">{t.wiki.loadingGraph}</p>}>
          <WikiGraph wikiId={wiki.id} version={version} center={center} onCenterChange={setCenter} onOpenPage={open} />
        </Suspense>
        <WikiBrowser wikiId={wiki.id} version={version} onOpen={open} />
      </div>}
      {tab === 'page' && <div className="space-y-4">
        <Button variant="ghost" onClick={() => setTab('map')}><ArrowLeftIcon size={18} aria-hidden />{t.wiki.map}</Button>
        {!wide && pageGraph}
        <WikiPage wikiId={wiki.id} slug={slug} onNavigate={open} onOpenDocument={onOpenDocument} onShowGraph={next => { setCenter(next); setTab('map') }} sideGraph={wide ? pageGraph : undefined} />
      </div>}
    </div>
    {rebuilding && <Dialog title={t.wiki.rebuildTitle} onClose={() => setRebuilding(false)} dismissible={!busy}>
      <p className="mb-5 text-sm leading-6 text-muted">{t.wiki.rebuildText}</p>
      <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setRebuilding(false)} disabled={busy}>{t.common.cancel}</Button><Button busy={busy} onClick={() => void start('full')}>{t.wiki.rebuild}</Button></div>
    </Dialog>}
  </div>
}
