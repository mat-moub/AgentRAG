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

/** What part of the graph the server is asked for. */
interface GraphRequest { wikiId: number; version: string | null; center: string | null; depth: number; sources: boolean; hidden: Set<string> }

function useGraph({ wikiId, version, center, depth, sources, hidden }: GraphRequest) {
  const [graph, setGraph] = useState<api.WikiGraph | null>(null)
  const [error, setError] = useState('')
  const kindsKey = [...hidden].toSorted().join(',')
  useEffect(() => {
    const controller = new AbortController()
    const shown = kindOrder.filter(kind => !kindsKey.split(',').includes(kind))
    api.getWikiGraph(wikiId, {
      center: center ?? undefined, depth: center ? depth : undefined, includeSources: sources,
      kinds: shown.length === kindOrder.length ? undefined : shown,
    }, controller.signal)
      .then(result => { if (!controller.signal.aborted) { setGraph(result); setError('') } })
      .catch(e => { if (!controller.signal.aborted) setError(api.errorMessage(e)) })
    return () => controller.abort()
  }, [wikiId, version, center, depth, sources, kindsKey])
  return { graph, error }
}

/** The nodes and links handed to the graph library, which mutates them: they are copies. */
function useGraphData(graph: api.WikiGraph | null, hiddenLinks: Set<string>) {
  // Nodes stay the same objects when only the link filter changes.
  const nodes = useMemo<DrawnNode[]>(() => (graph?.nodes ?? []).map(node => ({ ...node })), [graph])
  const byId = useMemo(() => new Map(nodes.map(node => [node.id, node])), [nodes])
  const data = useMemo(() => ({
    nodes,
    // No edge may point at a missing node, and hiding a kind of link never removes a node.
    links: (graph?.edges ?? []).filter(edge => byId.has(edge.source) && byId.has(edge.target) && !hiddenLinks.has(edge.kind)).map(edge => ({ ...edge })),
  }), [graph, nodes, byId, hiddenLinks])
  return { data, byId }
}

/** Interactive graph of the pages and their typed links, whole or around one page. The `selected` page is ringed. */
export function WikiGraph({ wikiId, version, center, selected, onCenterChange, onOpenPage }: {
  wikiId: number; version: string | null; center: string | null; selected: string | null
  onCenterChange: (slug: string | null) => void; onOpenPage: (slug: string) => void
}) {
  const { t } = useI18n()
  const filters = useGraphFilters()
  const [sources, setSources] = useState(false)
  const [depth, setDepth] = useState(2)
  const palette = usePalette()
  const { graph, error } = useGraph({ wikiId, version, center, depth, sources, hidden: filters.hidden })
  const { data, byId } = useGraphData(graph, filters.hiddenLinks)

  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={sources} onChange={e => setSources(e.target.checked)} />{t.wiki.showSources}</label>
      {center && <CenterControls title={byId.get(center)?.label ?? center} depth={depth} onDepthChange={setDepth} onShowWhole={() => onCenterChange(null)} />}
    </div>
    {error && <Notice>{error}</Notice>}
    {graph?.truncated && <p role="status" className="rounded-control bg-subtle p-3 text-sm leading-6 text-muted">{t.wiki.truncated}</p>}
    <div className="relative overflow-hidden rounded-panel border border-line bg-surface">
      <GraphCanvas data={data} byId={byId} selected={selected} palette={palette} onOpenPage={onOpenPage} empty={!!graph && !data.nodes.length} />
      <GraphLegend filters={filters} palette={palette} sources={sources} />
    </div>
  </div>
}

/** The page the graph is drawn around, and how far it goes. */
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
