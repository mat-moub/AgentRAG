import { useEffect, useState } from 'react'
import type { WikiGraphEdge, WikiGraphNode } from '../../api'
import { LegendPopover } from '../../components/LegendPopover'
import { useI18n } from '../../i18n'
import {
  drawnRadius, linkStyleOf, maxLabelLength, nodeAlpha, nodeRadius, nodeStyleOf, placeLabels, shapePath, truncateLabel,
} from '../wiki/wikiGraphStyle'
import type { LabelBox } from '../wiki/wikiGraphStyle'
import { sampleWiki } from './sampleWiki'

/**
 * Where each page of the sketch sits, in an 800 × 480 drawing: the documentation on the left, around the page of the
 * hero's question (remote work), and the code that applies it on the right, as the full wiki view sorts them. Fixed
 * places keep the drawing calm and the same on every visit, where the real graph runs a force layout.
 */
const places: Record<string, [x: number, y: number]> = {
  'remote-work': [230, 230],
  'remote-3-days': [125, 128], 'remote-after-trial': [112, 330], 'manager-agreement': [268, 360],
  'home-equipment': [330, 105], 'device-security': [372, 262], 'encrypted-laptops': [352, 425],
  'working-week': [84, 42], 'trial-period': [72, 432], 'line-manager': [190, 440],
  'remote-work-policy': [545, 196], 'remote-calendar': [474, 304], 'remote-quota-badge': [716, 136],
  'manager-inbox': [528, 412], 'post-remote-days': [712, 382], 'get-remote-days': [604, 330],
  'remote-day': [640, 56], employee: [484, 66], 'src-remote-work': [684, 252],
}
const centre = 'remote-work'
/** The height of the drawing at rest, for a width of 800. */
const baseHeight = 480

/** The order pages appear in: the feature, its rules and ideas, then the code, the module last. */
const order = Object.keys(places)
const codeStart = order.indexOf('remote-work-policy')

// The drawing is shown smaller than the real graph at its usual zoom: shapes, arrows and strokes are scaled up to match.
const zoom = 1.25
const fontSize = 15
const curvature = 0.12
/** Faint links first, implementation links on top, as their weight in the real graph. */
const layer = ['related', 'part-of', 'exposes', 'depends-on', 'uses', 'stores', 'governs', 'implements']

type Point = { x: number; y: number }
/** Where a page sits, its height stretched by `stretch` when the drawing fills a taller frame. */
const at = (id: string, stretch = 1): Point => ({ x: places[id][0], y: places[id][1] * stretch })

/** The control point of a link, bent as the real graph bends them (force-graph's linkCurvature). */
function controlPoint(from: Point, to: Point): Point {
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  const angle = Math.atan2(to.y - from.y, to.x - from.x)
  return { x: (from.x + to.x) / 2 + length * curvature * Math.cos(angle - Math.PI / 2), y: (from.y + to.y) / 2 + length * curvature * Math.sin(angle - Math.PI / 2) }
}
const bezier = (p0: Point, c: Point, p1: Point, t: number): Point =>
  ({ x: (1 - t) ** 2 * p0.x + 2 * (1 - t) * t * c.x + t ** 2 * p1.x, y: (1 - t) ** 2 * p0.y + 2 * (1 - t) * t * c.y + t ** 2 * p1.y })

/** The arrow head at the edge of the target, pointing along the curve, shaped like force-graph's (a notched triangle). */
function arrowHead(p0: Point, c: Point, p1: Point, targetRadius: number, length: number): string {
  let [low, high] = [0, 1]
  for (let i = 0; i < 24; i++) {
    const middle = (low + high) / 2
    const point = bezier(p0, c, p1, middle)
    if (Math.hypot(point.x - p1.x, point.y - p1.y) > targetRadius) low = middle; else high = middle
  }
  const tip = bezier(p0, c, p1, low)
  const tangent = { x: 2 * (1 - low) * (c.x - p0.x) + 2 * low * (p1.x - c.x), y: 2 * (1 - low) * (c.y - p0.y) + 2 * low * (p1.y - c.y) }
  const size = Math.hypot(tangent.x, tangent.y) || 1
  const [ux, uy] = [tangent.x / size, tangent.y / size]
  const half = length / 1.6 / 2
  const tail = { x: tip.x - ux * length, y: tip.y - uy * length }
  const notch = { x: tip.x - ux * length * 0.8, y: tip.y - uy * length * 0.8 }
  const f = (value: number) => Math.round(value * 100) / 100
  return `M${f(tip.x)} ${f(tip.y)}L${f(tail.x - uy * half)} ${f(tail.y + ux * half)}L${f(notch.x)} ${f(notch.y)}L${f(tail.x + uy * half)} ${f(tail.y - ux * half)}Z`
}

const labelTop = (node: WikiGraphNode, stretch: number) => at(node.id, stretch).y + nodeRadius(node.kind, node.degree) * zoom + (node.id === centre ? 6 : 2.5)

/** Labels the real graph would keep: the centre first, then the most linked pages; one that would overlap is dropped. */
function placedLabels(nodes: WikiGraphNode[], stretch: number): Set<string> {
  const ranked = [...nodes.filter(node => node.id === centre), ...nodes.filter(node => node.id !== centre).toSorted((a, b) => b.degree - a.degree)]
  const boxes: LabelBox[] = ranked.map(node => {
    // Width estimated from the length: about 0.52 em per character in DM Sans.
    const width = Array.from(truncateLabel(node.label)).length * fontSize * 0.52
    return { id: node.id, left: places[node.id][0] - width / 2, top: labelTop(node, stretch), width, height: fontSize * 1.25 }
  })
  return new Set(placeLabels(boxes, 2).map(box => box.id))
}

const linkKey = (edge: WikiGraphEdge) => `${edge.source}-${edge.target}-${edge.kind}`

/**
 * The example wiki around remote work, drawn as the wiki graph draws it (same shapes, sizes by number of links,
 * curved links and arrow heads), page by page: documentation first, then the code, then the implementation links
 * that join them. The animation runs once when mounted; without motion everything is there. With `fill`, the
 * drawing takes the whole height of its frame: the pages spread out vertically, up to twice as tall, and the
 * drawing is centred beyond that.
 */
export function WikiSketch({ fill = false }: { fill?: boolean }) {
  const { t, locale } = useI18n()
  const [frame, setFrame] = useState<HTMLElement | null>(null)
  const [height, setHeight] = useState(baseHeight)
  useEffect(() => {
    if (!fill || !frame || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height: frameHeight } = entry.contentRect
      if (width > 0) setHeight(Math.round(Math.min(baseHeight * 2, Math.max(baseHeight, frameHeight / width * 800))))
    })
    observer.observe(frame)
    return () => observer.disconnect()
  }, [fill, frame])
  const stretch = fill ? height / baseHeight : 1
  const wiki = sampleWiki(locale)
  const nodes = wiki.nodes.filter(node => node.id in places)
  const byId = new Map(nodes.map(node => [node.id, node]))
  const edges = wiki.edges.filter(edge => edge.source in places && edge.target in places)
    .toSorted((a, b) => layer.indexOf(a.kind) - layer.indexOf(b.kind))
  const labelled = placedLabels(nodes, stretch)
  // Documentation links appear with the documentation, code links with the code, implementation links last.
  const edgeDelay = (edge: WikiGraphEdge) => edge.kind === 'implements'
    ? 3600 + Math.max(order.indexOf(edge.source), order.indexOf(edge.target)) * 45
    : 300 + Math.max(order.indexOf(edge.source), order.indexOf(edge.target)) * 150
  const implementations = edges.filter(edge => edge.kind === 'implements').length
  const legendGlyph = (kind: string) => {
    const style = nodeStyleOf(kind)
    const colour = `var(${style.token})`
    return <svg key={kind} viewBox="0 0 16 16" className="size-3.5 shrink-0" aria-hidden>
      {style.hollow
        ? <path d={shapePath(style.shape, 8, 8, 6.5 - style.strokeWidth / 2)} fill="var(--color-surface)" stroke={colour} strokeWidth={style.strokeWidth} />
        : <path d={shapePath(style.shape, 8, 8, 6.5)} fill={colour} />}
    </svg>
  }
  // Filling, the drawing lies over its frame so it never sets the frame's height itself.
  return <figure ref={setFrame} className={`relative m-0 ${fill ? 'h-full min-h-[22rem]' : ''}`}>
    <svg viewBox={`0 0 800 ${fill ? height : baseHeight}`} className={fill ? 'absolute inset-0 size-full' : 'h-auto w-full'} role="img" aria-label={t.landing.how.wikiLabel(byId.get(centre)?.label ?? centre, nodes.length, implementations)}>
      {edges.map(edge => {
        const style = linkStyleOf(edge.kind)
        const [from, to] = [at(edge.source, stretch), at(edge.target, stretch)]
        const control = controlPoint(from, to)
        const implementsLink = edge.kind === 'implements'
        const colour = `var(${style.token})`
        const delay = edgeDelay(edge)
        const target = byId.get(edge.target)!
        return <g key={linkKey(edge)}>
          <path d={`M${from.x} ${from.y}Q${control.x} ${control.y} ${to.x} ${to.y}`} fill="none" stroke={colour} strokeOpacity={style.alpha}
            strokeWidth={style.width * zoom} strokeDasharray={implementsLink ? undefined : style.dash?.map(value => value * zoom).join(' ')}
            pathLength={implementsLink ? 1 : undefined} className={implementsLink ? 'wiki-sketch-draw' : 'wiki-sketch-fade'} style={{ animationDelay: `${delay}ms` }} />
          {style.arrow > 0 && <path d={arrowHead(from, control, to, nodeRadius(target.kind, target.degree) * zoom, style.arrow * zoom * 1.3)}
            fill={colour} fillOpacity={Math.min(1, style.alpha + 0.2)} className="wiki-sketch-fade" style={{ animationDelay: `${delay + (implementsLink ? 700 : 0)}ms` }} />}
        </g>
      })}
      {nodes.map(node => {
        const style = nodeStyleOf(node.kind)
        const { x, y } = at(node.id, stretch)
        const index = order.indexOf(node.id)
        const r = drawnRadius(node.kind, node.degree) * zoom
        const colour = `var(${style.token})`
        const delay = index < codeStart ? index * 150 : 1900 + (index - codeStart) * 150
        return <g key={node.id} className="wiki-sketch-node" style={{ animationDelay: `${delay}ms` }}>
          <g opacity={nodeAlpha(node.kind, node.degree)}>
            {/* A surface outline keeps overlapping shapes apart, as in the graph. */}
            <path d={shapePath(style.shape, x, y, r + 0.75)} fill="none" stroke="var(--color-surface)" strokeWidth="1.5" strokeLinejoin="round" />
            {style.hollow
              ? <path d={shapePath(style.shape, x, y, r - style.strokeWidth * zoom / 2)} fill="var(--color-surface)" stroke={colour} strokeWidth={style.strokeWidth * zoom} />
              : <path d={shapePath(style.shape, x, y, r)} fill={colour} />}
          </g>
          {/* The page the drawing is centred on wears the ink ring of the selected page. */}
          {node.id === centre && <path d={shapePath('circle', x, y, r + 4.5)} fill="none" stroke="var(--color-ink)" strokeWidth="2" />}
          {labelled.has(node.id) && <text x={x} y={labelTop(node, stretch)} textAnchor="middle" dominantBaseline="hanging" fontSize={fontSize}
            className="fill-ink" stroke="var(--color-surface)" strokeWidth="3" strokeLinejoin="round" paintOrder="stroke">
            {truncateLabel(node.label, maxLabelLength)}
          </text>}
        </g>
      })}
    </svg>
    {/* The legend waits behind a button in the corner, as on the real wiki, so the drawing keeps the room. */}
    <LegendPopover label={t.common.legend} title={t.common.legend} className="top-0 right-0" panelClassName="w-72 max-h-80">
      <ul className="space-y-2.5 text-xs text-muted">
        <li className="flex items-start gap-2"><span className="flex shrink-0 gap-1 pt-0.5">{['feature', 'rule', 'concept'].map(legendGlyph)}</span>{t.landing.how.legendDocs}</li>
        <li className="flex items-start gap-2"><span className="flex shrink-0 gap-1 pt-0.5">{['module', 'component', 'api', 'data-entity'].map(legendGlyph)}</span>{t.landing.how.legendCode}</li>
        <li className="flex items-start gap-2">
          <svg viewBox="0 0 28 14" className="mt-0.5 h-3.5 w-7 shrink-0" aria-hidden><line x1="1" y1="7" x2="20" y2="7" stroke="var(--color-ink)" strokeOpacity="0.7" strokeWidth="1.5" /><path d="M27 7L20 3.5L20 10.5Z" fill="var(--color-ink)" fillOpacity="0.7" /></svg>
          {t.landing.how.legendImplements}
        </li>
      </ul>
    </LegendPopover>
  </figure>
}
