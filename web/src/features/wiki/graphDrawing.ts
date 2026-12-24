import type { WikiGraphNode } from '../../api'
import type { Palette } from './graphPalette'
import { drawnRadius, labelCandidates, linkStyleOf, nodeAlpha, nodeRadius, nodeStyleOf, placeLabels, shapePath, truncateLabel, withAlpha } from './wikiGraphStyle'
import type { LabelBox } from './wikiGraphStyle'

export interface DrawnNode extends WikiGraphNode { x?: number; y?: number }
export interface GraphLink { source: string | DrawnNode; target: string | DrawnNode; kind: string }

/** What the drawing depends on besides the nodes and links themselves. */
export interface GraphScene {
  palette: Palette
  /** The page whose card is open beside the graph. */
  selected: string | null
  /** The hovered page first, then its neighbours; empty when none is hovered. */
  focusOrder: string[]
  /** The same pages, or null when none is hovered. */
  focus: Set<string> | null
}

/** The library replaces the ends of a link, given as IDs, with its nodes. */
export const endId = (end: string | DrawnNode | number | undefined) => typeof end === 'object' ? end.id : String(end)
const fadedAlpha = 0.12
const labelFont = (scale: number) => `${12 / scale}px 'DM Sans Variable', sans-serif`

const colourOf = (palette: Palette, token: string) => palette[token] ?? palette['--color-muted']

/** Colour of a link: hovering a page brings out the links around it and fades the others. */
export function linkColour(link: GraphLink, { palette, focus }: GraphScene) {
  const style = linkStyleOf(link.kind)
  const focused = focus?.has(endId(link.source)) && focus.has(endId(link.target))
  const alpha = !focus ? style.alpha : focused ? style.focusAlpha ?? style.alpha : style.alpha * fadedAlpha
  return withAlpha(colourOf(palette, style.token), alpha)
}

export function drawNode(node: DrawnNode, context: CanvasRenderingContext2D, { palette, focus, selected }: GraphScene) {
  const style = nodeStyleOf(node.kind)
  const [x, y] = [node.x ?? 0, node.y ?? 0]
  const r = drawnRadius(node.kind, node.degree)
  const colour = colourOf(palette, style.token)
  const surface = palette['--color-surface']
  context.save()
  // Hovering brings the focused pages to full colour and fades the rest.
  context.globalAlpha = focus ? (focus.has(node.id) ? 1 : fadedAlpha) : nodeAlpha(node.kind, node.degree)
  // A surface outline keeps overlapping nodes apart.
  context.lineJoin = 'round'
  context.strokeStyle = surface
  context.lineWidth = 1.5
  context.stroke(new Path2D(shapePath(style.shape, x, y, r + 0.75)))
  if (style.hollow) {
    context.fillStyle = surface
    context.fill(new Path2D(shapePath(style.shape, x, y, r)))
    context.strokeStyle = colour
    context.lineWidth = style.strokeWidth
    context.stroke(new Path2D(shapePath(style.shape, x, y, r - style.strokeWidth / 2)))
  } else {
    context.fillStyle = colour
    context.fill(new Path2D(shapePath(style.shape, x, y, r)))
  }
  if (style.outerRing) {
    context.strokeStyle = colour
    context.lineWidth = 1.25
    context.stroke(new Path2D(shapePath('circle', x, y, r + 3.5)))
  }
  if (node.id === selected) {
    context.strokeStyle = palette['--color-ink']
    context.lineWidth = 2
    context.stroke(new Path2D(shapePath('circle', x, y, r + (style.outerRing ? 7 : 4.5))))
  }
  context.restore()
}

/** The area that reacts to the pointer, a little larger than the node. */
export function drawPointerArea(node: DrawnNode, colour: string, context: CanvasRenderingContext2D) {
  context.fillStyle = colour
  context.beginPath()
  context.arc(node.x ?? 0, node.y ?? 0, nodeRadius(node.kind, node.degree) + 4, 0, 2 * Math.PI)
  context.fill()
}

/** Labels are drawn in one pass after the nodes, so that they can avoid each other. */
export function drawLabels(nodes: DrawnNode[], byId: Map<string, DrawnNode>, context: CanvasRenderingContext2D, scale: number, { palette, focusOrder, selected }: GraphScene) {
  const ids = labelCandidates(nodes, { focus: focusOrder, selected, zoom: scale })
  context.save()
  context.font = labelFont(scale)
  const pad = 2 / scale
  const lineHeight = 12 * 1.25 / scale
  const boxes: (LabelBox & { text: string })[] = []
  for (const id of ids) {
    const node = byId.get(id)
    if (!node || node.x === undefined || node.y === undefined) continue
    const text = truncateLabel(node.label)
    const width = context.measureText(text).width + 2 * pad
    const extra = (node.id === selected ? 6 : 2.5) / scale
    boxes.push({ id, text, width, height: lineHeight, left: node.x - width / 2, top: node.y + nodeRadius(node.kind, node.degree) + extra })
  }
  context.textAlign = 'center'
  context.textBaseline = 'top'
  context.lineJoin = 'round'
  context.lineWidth = 3 / scale
  for (const box of placeLabels(boxes, 2 / scale) as typeof boxes) {
    context.strokeStyle = palette['--color-surface']
    context.strokeText(box.text, box.left + box.width / 2, box.top + pad)
    context.fillStyle = palette['--color-ink']
    context.fillText(box.text, box.left + box.width / 2, box.top + pad)
  }
  context.restore()
}
