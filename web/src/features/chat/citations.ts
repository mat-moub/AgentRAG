import type { CitedSources } from '../../api'

/** Link target of a citation chip in an answer's Markdown: "#source-3" names the answer's third source. */
export const sourceHref = (number: number) => `#source-${number}`
/** Id of the card of one source of one answer, which its citation chips move the focus to. */
export const sourceCardId = (answerId: number, number: number) => `answer-${answerId}-source-${number}`
export const sourceNumber = (href: string | undefined) => /^#source-(\d+)$/.exec(href ?? '')?.[1]

/**
 * Turns each citation the answer wrote ("[Guide · passage 3]") into Markdown links to its numbered sources, which
 * the answer renders as chips. The longest citations are replaced first, so that one holding another stays whole.
 */
export function linkCitations(text: string, sources: CitedSources | undefined): string {
  if (!sources) return text
  return sources.citations.toSorted((a, b) => b.text.length - a.text.length)
    .reduce((linked, citation) => linked.split(citation.text).join(citation.sources.map(n => `[${n}](${sourceHref(n)})`).join('')), text)
}
