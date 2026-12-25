import { Suspense, lazy, useRef, useState } from 'react'
import type { ComponentProps } from 'react'
import type { Doc, Folder, Wiki } from '../../api'
import { wikiRunActive } from '../../api'
import { useI18n } from '../../i18n'
import { useWiki } from './useWiki'
import type { WikiState } from './useWiki'
import { WikiBenchmark } from './benchmark/WikiBenchmark'
import { WikiBrowser } from './WikiBrowser'
import { RebuildDialog, WikiHeader } from './WikiHeader'
import { WikiIntro } from './WikiIntro'
import { WikiPage } from './WikiPage'
import { entrySlug } from './wikiMarkdown'

/** Loaded on demand: the graph library is large. */
const LazyWikiGraph = lazy(() => import('./WikiGraph').then(module => ({ default: module.WikiGraph })))

function WikiGraph(props: ComponentProps<typeof LazyWikiGraph>) {
  const { t } = useI18n()
  return <Suspense fallback={<p role="status" className="text-sm text-muted">{t.wiki.loadingGraph}</p>}><LazyWikiGraph {...props} /></Suspense>
}

/** True for a wiki that has no page yet and no run that would write some. */
const neverBuilt = (wiki: Wiki, { status, run }: WikiState) => !wiki.refreshedUtc && (status?.pages ?? wiki.pages) === 0 && !wikiRunActive(run)

const noDocuments: Doc[] = []

/** The wiki of one folder: its status, the background run that refreshes it, then its graph beside the card of one page, the list of all pages, or
 * what the graph brings to searches. `documents` are those of the folder. */
export function WikiHome({ folder, documents = noDocuments, onOpenDocument }: { folder: Folder; documents?: Doc[]; onOpenDocument: (documentId: number) => boolean }) {
  const { t } = useI18n()
  const state = useWiki(folder.id)
  const { wiki } = state
  if (wiki === undefined) return <p role="status" className="p-5 text-sm text-muted sm:px-10">{t.wiki.loading}</p>
  // No wiki, or one that was never built: explain what a wiki is for and offer to create or build it.
  if (wiki === null || neverBuilt(wiki, state))
    return <WikiIntro folder={folder} wiki={wiki} busy={state.busy} error={state.error}
      onCreate={next => void state.create(next)} onBuild={() => void state.start('incremental')} />
  return <WikiSections wiki={wiki} state={state} documents={documents} onOpenDocument={onOpenDocument} />
}

/** Brings the top of a part of the page back into view: the card and the graph are above one another on narrow screens. */
function reveal(part: HTMLElement | null) {
  const top = part?.getBoundingClientRect().top ?? 0
  if (top < 0 || top > window.innerHeight / 2) part?.scrollIntoView({ block: 'start', behavior: 'smooth' })
}

function WikiSections({ wiki, state, documents, onOpenDocument }: { wiki: Wiki; state: WikiState; documents: Doc[]; onOpenDocument: (documentId: number) => boolean }) {
  const { t } = useI18n()
  const [view, setView] = useState<View>('graph')
  // Arriving on a graph opens its entry document, beside the whole graph.
  const [slug, setSlug] = useState(entrySlug)
  const [center, setCenter] = useState<string | null>(null)
  const [rebuilding, setRebuilding] = useState(false)
  const graph = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLElement>(null)
  const open = (next: string) => { setSlug(next); setView('graph'); reveal(card.current) }
  const toggleAround = () => { setCenter(center === slug ? null : slug); reveal(graph.current) }
  const rebuild = () => void state.start('full').finally(() => setRebuilding(false))
  const version = wiki.refreshedUtc
  return <div className="min-h-0 flex-1 animate-enter overflow-y-auto">
    <div className="mx-auto w-full max-w-7xl space-y-3 px-5 py-3 sm:space-y-4 sm:px-10 sm:py-5">
      <WikiHeader wiki={wiki} state={state} onRebuild={() => setRebuilding(true)}><ViewSwitch view={view} onChange={setView} /></WikiHeader>
      {view === 'graph' && <div className="grid min-w-0 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(22rem,28rem)] xl:gap-8">
        {/* On wide screens the graph stays in view while a long card scrolls beside it. */}
        <div ref={graph} className="min-w-0 scroll-mt-4 xl:sticky xl:top-4 xl:self-start">
          <WikiGraph wikiId={wiki.id} version={version} center={center} selected={slug} onCenterChange={setCenter} onOpenPage={open} />
        </div>
        <section ref={card} aria-label={t.wiki.selectedPage} className="min-w-0">
          <WikiPage wikiId={wiki.id} version={version} slug={slug} around={center === slug} onNavigate={open} onOpenDocument={onOpenDocument} onToggleAround={toggleAround} />
        </section>
      </div>}
      {view === 'list' && <WikiBrowser wikiId={wiki.id} version={version} onOpen={open} />}
      {view === 'benchmark' && <WikiBenchmark wiki={wiki} documents={documents} building={!!wikiRunActive(state.run)} />}
    </div>
    {rebuilding && <RebuildDialog busy={state.busy} onConfirm={rebuild} onClose={() => setRebuilding(false)} />}
  </div>
}

type View = 'graph' | 'list' | 'benchmark'

/** The choice between the graph, the list and the benchmark, quieter than the tabs of the workspace above. */
function ViewSwitch({ view, onChange }: { view: View; onChange: (view: View) => void }) {
  const { t } = useI18n()
  const option = (name: View, label: string) => <button type="button" aria-pressed={view === name} onClick={() => onChange(name)}
    className={`relative min-h-9 rounded-control px-2.5 text-sm sm:px-3.5 font-medium transition-colors after:absolute after:-inset-y-1 after:inset-x-0 ${view === name ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'}`}>{label}</button>
  return <nav aria-label={t.wiki.sections} className="flex shrink-0 gap-1 rounded-lg bg-subtle p-1">
    {option('graph', t.wiki.map)}
    {option('list', t.wiki.list)}
    {option('benchmark', t.wiki.benchmark)}
  </nav>
}
