import { useEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import ForceGraph2D, { type ForceGraphMethods } from 'react-force-graph-2d'
import { forceCollide, forceX, forceY } from 'd3-force'
import { useI18n } from '../../i18n'
import { drawLabels, drawNode, drawPointerArea, endId, linkColour } from './graphDrawing'
import type { DrawnNode, GraphLink, GraphScene } from './graphDrawing'
import type { Palette } from './graphPalette'
import { kindName } from './wikiMarkdown'
import { edgeSentence, isRawSourceKind, linkStyleOf, nodeRadius, sideOf } from './wikiGraphStyle'

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c)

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

/** Draws the graph in its frame and brings out the page under the pointer. `empty`: there is nothing to draw. */
export function GraphCanvas({ data, byId, center, palette, compact, fitPadding, empty, onOpenPage }: {
  data: { nodes: DrawnNode[]; links: GraphLink[] }; byId: Map<string, DrawnNode>; center: string | null; palette: Palette
  compact: boolean; fitPadding: number; empty: boolean; onOpenPage: (slug: string) => void
}) {
  const { t } = useI18n()
  const frame = useRef<HTMLDivElement>(null)
  const fg = useRef<ForceGraphMethods<DrawnNode, GraphLink> | undefined>(undefined)
  const size = useFrameSize(frame, compact ? 160 : 320)
  const { focusOrder, focus, setHoverId } = useFocus(data.links, byId)
  useLayout(fg, data, compact, fitPadding)
  const scene: GraphScene = { palette, center, focusOrder, focus }

  // The canvas sits out of the flow: its pixel width must follow the frame, never widen it (which would widen the page on phones).
  return <div ref={frame} className={`relative min-w-0 ${compact ? 'h-56 lg:aspect-square lg:h-auto' : 'h-[28rem] lg:h-[34rem]'}`} role="img" aria-label={t.wiki.graphLabel}>
    {empty ? <p className="p-5 text-sm text-muted">{t.wiki.nothingToDraw}</p> : <div className="absolute inset-0 overflow-hidden">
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
}
