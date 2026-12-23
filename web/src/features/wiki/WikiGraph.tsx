import { useEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import ForceGraph2D, { type ForceGraphMethods } from 'react-force-graph-2d'
import { forceCollide, forceX, forceY } from 'd3-force'
import { Button, Notice } from '../../components/ui'
import * as api from '../../api'
import { useI18n } from '../../i18n'
import { drawLabels, drawNode, drawPointerArea, endId, linkColour } from './graphDrawing'
import type { DrawnNode, GraphLink, GraphScene } from './graphDrawing'
import { GraphLegend } from './GraphLegend'
import { usePalette } from './graphPalette'
import { useGraphFilters } from './useGraphFilters'
import { kindName, kindOrder } from './wikiMarkdown'
import { defaultLinkKinds, edgeSentence, isRawSourceKind, linkKindOrder, linkStyleOf, nodeRadius, sideOf } from './wikiGraphStyle'

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c)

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

/** The hovered page and its neighbours, which the drawing brings out. */
function useFocus(links: GraphLink[], byId: Map<string, DrawnNode>) {
  const [hoverId, setHoverId] = useState<string | null>(null)
  const neighbours = useMemo(() => {
    const map = new Map<string, Set<string>>()
    for (const link of links) {
      const [a, b] = [endId(link.source), endId(link.target)]
      if (!map.has(a)) map.set(a, new Set())
      if (!map.has(b)) map.set(b, new Set())
      map.get(a)!.add(b)
      map.get(b)!.add(a)
    }
    return map
  }, [links])
  // The hovered node first, then its neighbours by decreasing degree.
  const focusOrder = useMemo(() => {
    if (!hoverId || !byId.has(hoverId)) return []
    const near = [...(neighbours.get(hoverId) ?? [])].filter(id => byId.has(id)).toSorted((a, b) => byId.get(b)!.degree - byId.get(a)!.degree)
    return [hoverId, ...near]
  }, [hoverId, neighbours, byId])
  const focus = useMemo(() => focusOrder.length ? new Set(focusOrder) : null, [focusOrder])
  return { focusOrder, focus, setHoverId }
}

/** Size of the frame, at least large enough to draw in. */
function useFrameSize(frame: RefObject<HTMLDivElement | null>, minHeight: number) {
  const [size, setSize] = useState({ width: 600, height: 480 })
  useEffect(() => {
    const element = frame.current
    if (!element) return
    const measure = () => setSize({ width: Math.max(element.clientWidth, 200), height: Math.max(element.clientHeight, minHeight) })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [frame, minHeight])
  return size
}

/** Places the nodes and fits the map in its frame each time what it draws changes. */
function useLayout(fg: RefObject<ForceGraphMethods<DrawnNode, GraphLink> | undefined>, data: object, compact: boolean, fitPadding: number) {
  // Spacing: charge, link distances, collisions, and in the full view documentation on the left and code on the right.
  useEffect(() => {
    const graphRef = fg.current
    if (!graphRef) return
    const factor = compact ? 0.8 : 1
    const radiusOf = (node: DrawnNode) => nodeRadius(node.kind, node.degree)
    graphRef.d3Force('charge')?.strength((node: DrawnNode) => -220 * (0.85 + radiusOf(node) / 50)).distanceMax(600)
    graphRef.d3Force('link')?.distance((link: GraphLink) => linkStyleOf(link.kind).distance * factor).strength((link: GraphLink) => linkStyleOf(link.kind).strength)
    graphRef.d3Force('collide', forceCollide<DrawnNode>(node => radiusOf(node) + 10) as never)
    graphRef.d3Force('x', compact ? null : forceX<DrawnNode>(node => sideOf(node.kind)).strength(0.07) as never)
    graphRef.d3Force('y', compact ? null : forceY<DrawnNode>(0).strength(0.05) as never)
    graphRef.d3ReheatSimulation()
  }, [fg, data, compact])
  useEffect(() => {
    const timer = window.setTimeout(() => fg.current?.zoomToFit(400, fitPadding), 150)
    return () => window.clearTimeout(timer)
  }, [fg, data, fitPadding])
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
  const frame = useRef<HTMLDivElement>(null)
  const fg = useRef<ForceGraphMethods<DrawnNode, GraphLink> | undefined>(undefined)
  const size = useFrameSize(frame, compact ? 160 : 320)
  const { graph, error } = useGraph(sample, { wikiId, version, center, depth, sources, hidden: filters.hidden })
  const { data, byId } = useGraphData(graph, compact ? null : filters.shownLinks)
  const { focusOrder, focus, setHoverId } = useFocus(data.links, byId)
  // An example has room around it for its labels: nothing is cut at the edges.
  const fitPadding = sample ? 80 : 40
  useLayout(fg, data, compact, fitPadding)
  const scene: GraphScene = { palette, center, focusOrder, focus }

  return <div className="space-y-4">
    {!compact && <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      {!sample && <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={sources} onChange={e => setSources(e.target.checked)} />{t.wiki.showSources}</label>}
      {center && <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>{t.wiki.around} <strong className="font-medium">{byId.get(center)?.label ?? center}</strong></span>
        <label className="flex items-center gap-2">{t.wiki.depth}
          <select className="field w-auto py-1" value={depth} onChange={e => setDepth(Number(e.target.value))}>{[1, 2, 3, 4].map(value => <option key={value} value={value}>{value}</option>)}</select>
        </label>
        <Button variant="secondary" className="min-h-9 py-1.5" onClick={() => onCenterChange(null)}>{t.wiki.showWhole}</Button>
      </div>}
    </div>}
    {error && <Notice>{error}</Notice>}
    {!compact && graph?.truncated && <p role="status" className="rounded-control bg-subtle p-3 text-sm leading-6 text-muted">{t.wiki.truncated}</p>}
    <div className="relative overflow-hidden rounded-panel border border-line bg-surface">
      {/* The canvas sits out of the flow: its pixel width must follow the frame, never widen it (which would widen the page on phones). */}
      <div ref={frame} className={`relative min-w-0 ${compact ? 'h-56 lg:aspect-square lg:h-auto' : 'h-[28rem] lg:h-[34rem]'}`} role="img" aria-label={t.wiki.graphLabel}>
        {graph && !data.nodes.length ? <p className="p-5 text-sm text-muted">{t.wiki.nothingToDraw}</p> : <div className="absolute inset-0 overflow-hidden">
          <ForceGraph2D<DrawnNode, GraphLink> ref={fg} graphData={data} width={size.width} height={size.height} nodeId="id" cooldownTime={4000} warmupTicks={120}
            nodeRelSize={1} nodeVal={node => nodeRadius(node.kind, node.degree) ** 2}
            nodeLabel={node => `${escapeHtml(node.label)} · ${escapeHtml(kindName(node.kind))}${node.summary ? '<br/>' + escapeHtml(node.summary) : ''}`}
            nodeCanvasObject={(node, context) => drawNode(node, context, scene)} nodePointerAreaPaint={drawPointerArea}
            onRenderFramePost={(context, scale) => drawLabels(data.nodes, byId, context, scale, scene)}
            linkCurvature={0.12}
            linkColor={link => linkColour(link, scene)}
            linkWidth={link => linkStyleOf(link.kind).width} linkLineDash={link => linkStyleOf(link.kind).dash}
            linkDirectionalArrowLength={link => linkStyleOf(link.kind).arrow} linkDirectionalArrowRelPos={1}
            linkDirectionalArrowColor={link => linkColour(link, scene)}
            linkLabel={link => {
              const [from, to] = [byId.get(endId(link.source)), byId.get(endId(link.target))]
              return from && to ? escapeHtml(edgeSentence(link.kind, from.label, to.label)) : ''
            }}
            onNodeHover={node => setHoverId(node?.id ?? null)}
            onEngineStop={() => fg.current?.zoomToFit(400, fitPadding)}
            onNodeClick={node => { if (!isRawSourceKind(node.kind)) onOpenPage(node.id) }} /></div>}
      </div>
      {!compact && <GraphLegend filters={filters} palette={palette} sources={sources} />}
    </div>
    {compact && <p className="text-xs leading-5 text-muted">{t.wiki.compactHelp}</p>}
  </div>
}
