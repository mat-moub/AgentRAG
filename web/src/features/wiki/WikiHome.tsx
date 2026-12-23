import { Suspense, lazy, useState, useSyncExternalStore } from 'react'
import type { ComponentProps } from 'react'
import { ArrowLeftIcon } from '@phosphor-icons/react'
import { Button } from '../../components/ui'
import type { Folder, Wiki } from '../../api'
import { wikiRunActive } from '../../api'
import { useI18n } from '../../i18n'
import { useWiki } from './useWiki'
import type { WikiState } from './useWiki'
import { WikiBrowser } from './WikiBrowser'
import { RebuildDialog, WikiHeader } from './WikiHeader'
import { WikiIntro } from './WikiIntro'
import { WikiPage } from './WikiPage'

const wideQuery = '(min-width: 1024px)'
/** True on screens wide enough for the page's side panel (the lg breakpoint). */
function useWideScreen() {
  return useSyncExternalStore(
    notify => { const media = window.matchMedia?.(wideQuery); media?.addEventListener('change', notify); return () => media?.removeEventListener('change', notify) },
    () => window.matchMedia?.(wideQuery).matches ?? false,
    () => false)
}

/** Loaded on demand: the graph library is large. */
const LazyWikiGraph = lazy(() => import('./WikiGraph').then(module => ({ default: module.WikiGraph })))

function WikiGraph(props: ComponentProps<typeof LazyWikiGraph>) {
  const { t } = useI18n()
  return <Suspense fallback={<p role="status" className="text-sm text-muted">{t.wiki.loadingGraph}</p>}><LazyWikiGraph {...props} /></Suspense>
}

/** True for a wiki that has no page yet and no run that would write some. */
const neverBuilt = (wiki: Wiki, { status, run }: WikiState) => !wiki.refreshedUtc && (status?.pages ?? wiki.pages) === 0 && !wikiRunActive(run)

/** The wiki of one folder: its status, the background run that refreshes it, and tabs to browse, read and map its pages. */
export function WikiHome({ folder, onOpenDocument }: { folder: Folder; onOpenDocument: (documentId: number) => boolean }) {
  const { t } = useI18n()
  const state = useWiki(folder.id)
  const { wiki } = state
  if (wiki === undefined) return <p role="status" className="p-5 text-sm text-muted sm:px-10">{t.wiki.loading}</p>
  // No wiki, or one that was never built: explain what a wiki is for and offer to create or build it.
  if (wiki === null || neverBuilt(wiki, state))
    return <WikiIntro folder={folder} wiki={wiki} busy={state.busy} error={state.error}
      onCreate={next => void state.create(next)} onBuild={() => void state.start('incremental')} />
  return <WikiSections wiki={wiki} state={state} onOpenDocument={onOpenDocument} />
}

function WikiSections({ wiki, state, onOpenDocument }: { wiki: Wiki; state: WikiState; onOpenDocument: (documentId: number) => boolean }) {
  const { t } = useI18n()
  // Arriving on a wiki opens its overview page (slug index, written by every build); the map is one click away.
  const [tab, setTab] = useState<'map' | 'page'>('page')
  const [slug, setSlug] = useState('index')
  const [center, setCenter] = useState<string | null>(null)
  const [rebuilding, setRebuilding] = useState(false)
  const wide = useWideScreen()
  const open = (next: string) => { setSlug(next); setTab('page') }
  const rebuild = () => void state.start('full').finally(() => setRebuilding(false))
  const version = wiki.refreshedUtc
  // A small map of the page's neighbourhood: above the page on narrow screens, square in the side panel on wide ones.
  const pageGraph = <WikiGraph compact wikiId={wiki.id} version={version} center={slug} onCenterChange={() => {}} onOpenPage={open} />
  return <div className="min-h-0 flex-1 animate-enter overflow-y-auto">
    <div className="mx-auto w-full max-w-6xl space-y-6 px-5 py-6 sm:px-10">
      <WikiHeader wiki={wiki} state={state} onRebuild={() => setRebuilding(true)} />
      <nav aria-label={t.wiki.sections} className="flex gap-1 border-b border-line pb-2">
        <Button variant={tab === 'map' ? 'primary' : 'ghost'} aria-pressed={tab === 'map'} onClick={() => setTab('map')}>{t.wiki.map}</Button>
        <Button variant={tab === 'page' ? 'primary' : 'ghost'} aria-pressed={tab === 'page'} onClick={() => setTab('page')}>{t.wiki.page}</Button>
      </nav>
      {tab === 'map' && <div className="space-y-8">
        <WikiGraph wikiId={wiki.id} version={version} center={center} onCenterChange={setCenter} onOpenPage={open} />
        <WikiBrowser wikiId={wiki.id} version={version} onOpen={open} />
      </div>}
      {tab === 'page' && <div className="space-y-4">
        <Button variant="ghost" onClick={() => setTab('map')}><ArrowLeftIcon size={18} aria-hidden />{t.wiki.map}</Button>
        {!wide && pageGraph}
        <WikiPage wikiId={wiki.id} slug={slug} onNavigate={open} onOpenDocument={onOpenDocument} onShowGraph={next => { setCenter(next); setTab('map') }} sideGraph={wide ? pageGraph : undefined} />
      </div>}
    </div>
    {rebuilding && <RebuildDialog busy={state.busy} onConfirm={rebuild} onClose={() => setRebuilding(false)} />}
  </div>
}
