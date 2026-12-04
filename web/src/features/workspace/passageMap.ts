/** Categorical colours of documents on the passage map, in the order of their ids. */
export const documentColors = ['blue', 'teal', 'purple', 'terracotta', 'ochre', 'deep-teal', 'mauve', 'olive'].map(name => `var(--color-chart-${name})`)

/** More opaque when more similar to the search; fully opaque before a search. */
export function similarityOpacity(score: number | null) {
  return score == null || !Number.isFinite(score) ? 1 : 0.35 + 0.65 * Math.max(0, Math.min(1, score))
}
