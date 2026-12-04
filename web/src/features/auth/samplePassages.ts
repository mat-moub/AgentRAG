import type { Passage } from '../../api'

/** A small seeded generator (mulberry32): the sample map looks the same on every visit and in tests. */
export function seededRandom(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

/** Roughly normal noise from the sum of uniform draws, so points gather towards their centre. */
const noise = (random: () => number) => (random() + random() + random() - 1.5) / 1.5

// One cluster per document, as a 2D PCA projection draws documents on different subjects. The three documents of
// the example belong to one company, so their clusters sit close and touch where their subjects meet.
export const clusterCentres = [{ x: -0.4, y: 0.16 }, { x: 0.3, y: 0.3 }, { x: 0.04, y: -0.22 }]

/**
 * Passages that speak of another document's subject are drawn towards it: [document, text, other document, pull].
 * Remote work joins the handbook and the data protection policy; personal data and access join the policy and the
 * API guide.
 */
const bridges: [cluster: number, text: number, toward: number, pull: number][] = [
  [0, 0, 1, 0.3], [1, 3, 0, 0.55], [2, 3, 1, 0.55], [1, 5, 2, 0.4], [1, 2, 2, 0.2], [0, 2, 2, 0.2],
]

export interface SamplePoint { x: number; y: number; cluster: number; text: number }

/**
 * Points of the sample map: `perCluster` points per document, gathered around one sub-centre per text so that
 * passages of the same text sit side by side, as overlapping passages do.
 */
export function clusterPoints(perCluster: number, texts: number, seed = 7): SamplePoint[] {
  const random = seededRandom(seed)
  return clusterCentres.flatMap((centre, cluster) => {
    const subCentres = Array.from({ length: texts }, (_, text) => {
      const bridge = bridges.find(([from, of]) => from === cluster && of === text)
      const toward = bridge ? clusterCentres[bridge[2]] : centre
      const pull = bridge?.[3] ?? 0
      const x = centre.x + (toward.x - centre.x) * pull, y = centre.y + (toward.y - centre.y) * pull
      return { x: x + noise(random) * 0.42, y: y + noise(random) * 0.34 }
    })
    return Array.from({ length: perCluster }, (_, index) => {
      const text = index % texts
      return { x: subCentres[text].x + noise(random) * 0.12, y: subCentres[text].y + noise(random) * 0.11, cluster, text }
    })
  })
}

export interface SampleTexts { documents: readonly string[]; passages: readonly (readonly string[])[] }

const contains = (text: string, query: string) => !!query && text.toLowerCase().includes(query.toLowerCase())
const round = (value: number) => Math.round(value * 100) / 100

/**
 * The passages of the sample documents, scored for a query as Explore scores them: closer in meaning (on the map,
 * near the passages that contain the words) means a higher similarity; `exact` when the text contains the query.
 * Without a query the scores are null, as before a search.
 */
export function samplePassages(texts: SampleTexts, query: string, perCluster = 24): Passage[] {
  const points = clusterPoints(perCluster, texts.passages[0].length)
  const random = seededRandom(query.length * 31 + 11)
  const content = (point: SamplePoint) => texts.passages[point.cluster][point.text]
  const matches = points.filter(point => contains(content(point), query))
  const anchor = matches.length
    ? { x: matches.reduce((sum, point) => sum + point.x, 0) / matches.length, y: matches.reduce((sum, point) => sum + point.y, 0) / matches.length }
    : null
  return points.map((point, index) => {
    const exact = contains(content(point), query)
    const score = anchor
      ? round(Math.max(0.04, Math.min(0.92, 0.64 - 0.34 * Math.hypot(point.x - anchor.x, point.y - anchor.y) + (exact ? 0.08 : 0) + (random() - 0.5) * 0.06)))
      : null
    return {
      id: index + 1, documentId: point.cluster + 1, title: texts.documents[point.cluster], index: index % perCluster,
      content: content(point), x: point.x, y: point.y, score, exact,
    }
  })
}
