import { useEffect, useMemo, useState } from 'react'
import { MinusIcon, PlusIcon, XIcon } from '@phosphor-icons/react'
import { IconButton, Notice } from '../../components/ui'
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
    {error && <Notice>{error}</Notice>}
    {graph?.truncated && <p role="status" className="rounded-control bg-subtle p-3 text-sm leading-6 text-muted">{t.wiki.truncated}</p>}
    {/* Edge to edge on phones. The legend and the bar lie over the graph, which keeps its place and its size. */}
    <div className="relative -mx-5 overflow-hidden border-y border-line bg-surface [--graph-height:min(24rem,52dvh)] sm:mx-0 sm:rounded-panel sm:border sm:[--graph-height:26rem] xl:[--graph-height:clamp(26rem,calc(100dvh-12.5rem),52rem)]">
      <GraphCanvas data={data} byId={byId} selected={selected} palette={palette} onOpenPage={onOpenPage} empty={!!graph && !data.nodes.length} />
      <GraphLegend filters={filters} palette={palette} sources={sources} onSourcesChange={setSources} />
      {center && <CenterBar title={byId.get(center)?.label ?? center} depth={depth} onDepthChange={setDepth} onShowWhole={() => onCenterChange(null)} />}
    </div>
  </div>
}

const maxDepth = 4

/** The page the graph is drawn around, how many links away it goes, and the way back to the whole graph. */
function CenterBar({ title, depth, onDepthChange, onShowWhole }: { title: string; depth: number; onDepthChange: (depth: number) => void; onShowWhole: () => void }) {
  const { t } = useI18n()
  return <div className="absolute bottom-2 left-2 z-20 flex max-w-[calc(100%-1rem)] items-center rounded-control border border-line bg-surface/90 pl-3 text-xs shadow-sm backdrop-blur-sm">
    <span className="min-w-0 truncate" title={title}><span className="text-muted">{t.wiki.around}</span> <strong className="font-medium">{title}</strong></span>
    <span role="group" aria-label={t.wiki.depth} className="ml-1 flex items-center">
      <IconButton label={t.wiki.closer} disabled={depth === 1} onClick={() => onDepthChange(depth - 1)}><MinusIcon size={16} aria-hidden /></IconButton>
      <span aria-live="polite" className="w-3 text-center font-medium tabular-nums">{depth}</span>
      <IconButton label={t.wiki.farther} disabled={depth === maxDepth} onClick={() => onDepthChange(depth + 1)}><PlusIcon size={16} aria-hidden /></IconButton>
    </span>
    <IconButton label={t.wiki.showWhole} className="rounded-l-none border-l-line" onClick={onShowWhole}><XIcon size={16} aria-hidden /></IconButton>
  </div>
}
