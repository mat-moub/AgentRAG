import { defaultUrlTransform } from 'react-markdown'
import type { WikiLinkKind, WikiPageKind } from '../../api'
import { messages } from '../../i18n'

/** Same normalisation as the server's slugs: lower case, accents removed, anything but letters and digits collapsed to '-', trimmed. */
export function wikiSlug(text: string): string {
  return text.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '')
}

// Fenced blocks, inline code spans and wiki links, in this order of precedence, so links inside code stay untouched.
const tokens = /(?:^|\n)[ \t]*(```|~~~)[\s\S]*?(?:\n[ \t]*\1|$)|(`+)[\s\S]*?\2|\[\[([^\]\n|]+)(?:\|([^\]\n]*))?\]\]/g

/** Turns `[[slug|label]]` and `[[slug]]` into markdown links using the `wiki:` scheme. Code is left as is. */
export function wikiLinksToMarkdown(markdown: string): string {
  return markdown.replace(tokens, (match: string, _fence?: string, _ticks?: string, target?: string, label?: string) => {
    if (target === undefined) return match
    const slug = wikiSlug(target)
    if (!slug) return match
    const text = (label?.trim() || target.trim()).replace(/[[\]\\]/g, '\\$&')
    return `[${text}](wiki:${slug})`
  })
}

/** react-markdown strips unknown schemes by default; keep the wiki and citation ones. */
export const wikiUrlTransform = (url: string) => /^(wiki|doc|repo):/i.test(url) ? url : defaultUrlTransform(url)

export type WikiHref =
  | { type: 'page'; slug: string }
  | { type: 'document'; documentId: number; passage: string | null }
  | { type: 'repository'; repositoryId: number; path: string; fragment: string | null }
  | { type: 'external'; url: string }
  | { type: 'unknown' }

export function parseWikiHref(href: string | undefined): WikiHref {
  if (!href) return { type: 'unknown' }
  if (/^wiki:/i.test(href)) return { type: 'page', slug: href.slice(5) }
  const document = /^doc:(\d+)(?:#(.*))?$/i.exec(href)
  if (document) return { type: 'document', documentId: Number(document[1]), passage: document[2] || null }
  const repository = /^repo:(\d+)\/([^#]*)(?:#(.*))?$/i.exec(href)
  if (repository) {
    let path = repository[2]
    try { path = decodeURIComponent(path) } catch { /* keep the raw path */ }
    return { type: 'repository', repositoryId: Number(repository[1]), path, fragment: repository[3] || null }
  }
  if (/^https?:\/\//i.test(href)) return { type: 'external', url: href }
  return { type: 'unknown' }
}

/** The entry document, which every build writes. */
export const entrySlug = 'index'

export const kindOrder: WikiPageKind[] = ['overview', 'feature', 'rule', 'concept', 'module', 'component', 'data-entity', 'api', 'external', 'source']
/** Heading of a group of pages of one kind, in the plural. */
export const kindGroupLabel = (kind: string) => messages().wiki.kindGroups[kind] ?? kind
/** Name of one page kind; an unknown kind keeps its server name. */
export const kindName = (kind: string) => messages().wiki.kinds[kind] ?? kind
/** A typed link read from one of its ends: outgoing from the page, or back to it. */
export const linkLabel = (link: WikiLinkKind, direction: 'out' | 'back') => messages().wiki.linkLabels[link]?.[direction] ?? link
