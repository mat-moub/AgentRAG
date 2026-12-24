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
  // The library keeps the last page hovered once the pointer has left, or after a tap: hovering ends with the pointer.
  const inside = useRef(false)
  const pointer = {
    onPointerEnter: () => { inside.current = true },
    onPointerLeave: () => { inside.current = false; setHoverId(null) },
  }
  const hover = (id: string | null) => { if (inside.current) setHoverId(id) }
  return { focusOrder, focus, pointer, hover }
}

/** Size of the frame, at least large enough to draw in. */
function useFrameSize(frame: RefObject<HTMLDivElement | null>) {
  const [size, setSize] = useState({ width: 600, height: 480 })
  useEffect(() => {
    const element = frame.current
    if (!element) return
    const measure = () => setSize({ width: Math.max(element.clientWidth, 200), height: Math.max(element.clientHeight, 240) })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [frame])
  return size
}

/** Room kept around the fitted graph, for the labels at its edges. */
const fitPadding = 40

/** Places the nodes and fits the map in its frame each time what it draws changes. */
function useLayout(fg: RefObject<ForceGraphMethods<DrawnNode, GraphLink> | undefined>, data: object) {
  // Spacing: charge, link distances, collisions, and documentation on the left and code on the right.
  useEffect(() => {
    const graphRef = fg.current
    if (!graphRef) return
    const radiusOf = (node: DrawnNode) => nodeRadius(node.kind, node.degree)
    graphRef.d3Force('charge')?.strength((node: DrawnNode) => -220 * (0.85 + radiusOf(node) / 50)).distanceMax(600)
    graphRef.d3Force('link')?.distance((link: GraphLink) => linkStyleOf(link.kind).distance).strength((link: GraphLink) => linkStyleOf(link.kind).strength)
    graphRef.d3Force('collide', forceCollide<DrawnNode>(node => radiusOf(node) + 10) as never)
    graphRef.d3Force('x', forceX<DrawnNode>(node => sideOf(node.kind)).strength(0.07) as never)
    graphRef.d3Force('y', forceY<DrawnNode>(0).strength(0.05) as never)
    graphRef.d3ReheatSimulation()
  }, [fg, data])
  useEffect(() => {
    const timer = window.setTimeout(() => fg.current?.zoomToFit(400, fitPadding), 150)
    return () => window.clearTimeout(timer)
  }, [fg, data])
}

/** Draws the graph in its frame and brings out the page under the pointer. `empty`: there is nothing to draw. */
export function GraphCanvas({ data, byId, selected, palette, empty, onOpenPage }: {
  data: { nodes: DrawnNode[]; links: GraphLink[] }; byId: Map<string, DrawnNode>; selected: string | null; palette: Palette
  empty: boolean; onOpenPage: (slug: string) => void
}) {
  const { t } = useI18n()
  const frame = useRef<HTMLDivElement>(null)
  const fg = useRef<ForceGraphMethods<DrawnNode, GraphLink> | undefined>(undefined)
  const size = useFrameSize(frame)
  const { focusOrder, focus, pointer, hover } = useFocus(data.links, byId)
  useLayout(fg, data)
  const scene: GraphScene = { palette, selected, focusOrder, focus }

  // The canvas sits out of the flow: its pixel width must follow the frame, never widen it (which would widen the page on phones).
  return <div ref={frame} {...pointer} className="relative h-80 min-w-0 sm:h-[26rem] xl:h-[clamp(26rem,calc(100dvh-18rem),44rem)]" role="img" aria-label={t.wiki.graphLabel}>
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
        onNodeHover={node => hover(node?.id ?? null)}
        onEngineStop={() => fg.current?.zoomToFit(400, fitPadding)}
        onNodeClick={node => { if (!isRawSourceKind(node.kind)) onOpenPage(node.id) }} /></div>}
  </div>
}
