import { useEffect, useMemo, useState } from 'react'
import { Button, Notice } from '../../components/ui'
import * as api from '../../api'
import { useI18n } from '../../i18n'
import { GraphCanvas } from './GraphCanvas'
import type { DrawnNode } from './graphDrawing'
import { GraphLegend } from './GraphLegend'
import { usePalette } from './graphPalette'
import { useGraphFilters } from './useGraphFilters'
import { kindOrder } from './wikiMarkdown'
import { defaultLinkKinds, linkKindOrder } from './wikiGraphStyle'


/** A graph without the hidden page kinds, as the server would return it. */
function onlyKinds(graph: api.WikiGraph, hidden: Set<string>): api.WikiGraph {
  const nodes = graph.nodes.filter(node => !hidden.has(node.kind))
  const kept = new Set(nodes.map(node => node.id))
  return { nodes, edges: graph.edges.filter(edge => kept.has(edge.source) && kept.has(edge.target)), truncated: false }
}

/** What part of the wiki the map asks the server for. */
interface GraphRequest { wikiId?: number; version: string | null; center: string | null; depth: number; sources: boolean; hidden: Set<string> }

/** The graph to draw: `sample` when given, else the one of the wiki. */
function useGraph(sample: api.WikiGraph | undefined, { wikiId, version, center, depth, sources, hidden }: GraphRequest) {
  const [fetched, setGraph] = useState<api.WikiGraph | null>(null)
  const [error, setError] = useState('')
  const kindsKey = [...hidden].toSorted().join(',')
  useEffect(() => {
    if (sample || wikiId === undefined) return
    const controller = new AbortController()
    const shown = kindOrder.filter(kind => !kindsKey.split(',').includes(kind))
    api.getWikiGraph(wikiId, {
      center: center ?? undefined, depth: center ? depth : undefined, includeSources: sources,
      kinds: shown.length === kindOrder.length ? undefined : shown,
    }, controller.signal)
      .then(result => { if (!controller.signal.aborted) { setGraph(result); setError('') } })
      .catch(e => { if (!controller.signal.aborted) setError(api.errorMessage(e)) })
    return () => controller.abort()
  }, [sample, wikiId, version, center, depth, sources, kindsKey])
  const graph = useMemo(() => sample ? onlyKinds(sample, hidden) : fetched, [sample, hidden, fetched])
  return { graph, error }
}

/** The nodes and links handed to the graph library, which mutates them: they are copies. `linkKinds` null shows every link. */
function useGraphData(graph: api.WikiGraph | null, linkKinds: Set<string> | null) {
  // Nodes stay the same objects when only the link filter changes.
  const nodes = useMemo<DrawnNode[]>(() => (graph?.nodes ?? []).map(node => ({ ...node })), [graph])
  const byId = useMemo(() => new Map(nodes.map(node => [node.id, node])), [nodes])
  const data = useMemo(() => ({
    nodes,
    // No edge may point at a missing node, and hiding a kind of link never removes a node.
    links: (graph?.edges ?? []).filter(edge => byId.has(edge.source) && byId.has(edge.target) && (linkKinds?.has(edge.kind) ?? true)).map(edge => ({ ...edge })),
  }), [graph, nodes, byId, linkKinds])
  return { data, byId }
}

/** Interactive map of the wiki's pages and typed links, whole or around one page. */
export function WikiGraph({ wikiId, version, center, onCenterChange, onOpenPage, compact = false, sample }: {
  wikiId?: number; version: string | null; center: string | null; onCenterChange: (slug: string | null) => void; onOpenPage: (slug: string) => void
  /** A small map of the neighbourhood of one page, without filters or legend. */
  compact?: boolean
  /** A graph given as data instead of read from a wiki, such as the example on the landing page; kinds are filtered here. */
  sample?: api.WikiGraph
}) {
  const { t } = useI18n()
  // An example shows every kind of link, so its few pages read as one connected wiki.
  const filters = useGraphFilters(sample ? linkKindOrder : defaultLinkKinds)
  const [sources, setSources] = useState(false)
  const [chosenDepth, setDepth] = useState(2)
  const depth = compact ? 1 : chosenDepth
  const palette = usePalette()
  const { graph, error } = useGraph(sample, { wikiId, version, center, depth, sources, hidden: filters.hidden })
  const { data, byId } = useGraphData(graph, compact ? null : filters.shownLinks)

  return <div className="space-y-4">
    {!compact && <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      {!sample && <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={sources} onChange={e => setSources(e.target.checked)} />{t.wiki.showSources}</label>}
      {center && <CenterControls title={byId.get(center)?.label ?? center} depth={depth} onDepthChange={setDepth} onShowWhole={() => onCenterChange(null)} />}
    </div>}
    {error && <Notice>{error}</Notice>}
    {!compact && graph?.truncated && <p role="status" className="rounded-control bg-subtle p-3 text-sm leading-6 text-muted">{t.wiki.truncated}</p>}
    <div className="relative overflow-hidden rounded-panel border border-line bg-surface">
      {/* An example has room around it for its labels: nothing is cut at the edges. */}
      <GraphCanvas fitPadding={sample ? 80 : 40} data={data} byId={byId} center={center} palette={palette} compact={compact} onOpenPage={onOpenPage} empty={!!graph && !data.nodes.length} />
      {!compact && <GraphLegend filters={filters} palette={palette} sources={sources} />}
    </div>
    {compact && <p className="text-xs leading-5 text-muted">{t.wiki.compactHelp}</p>}
  </div>
}

/** The page the map is centred on, and how far around it the map goes. */
function CenterControls({ title, depth, onDepthChange, onShowWhole }: { title: string; depth: number; onDepthChange: (depth: number) => void; onShowWhole: () => void }) {
  const { t } = useI18n()
  return <div className="flex flex-wrap items-center gap-2 text-sm">
    <span>{t.wiki.around} <strong className="font-medium">{title}</strong></span>
    <label className="flex items-center gap-2">{t.wiki.depth}
      <select className="field w-auto py-1" value={depth} onChange={e => onDepthChange(Number(e.target.value))}>{[1, 2, 3, 4].map(value => <option key={value} value={value}>{value}</option>)}</select>
    </label>
    <Button variant="secondary" className="min-h-9 py-1.5" onClick={onShowWhole}>{t.wiki.showWhole}</Button>
  </div>
}
