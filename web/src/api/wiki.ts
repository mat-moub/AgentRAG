import { query, request, streamEvents } from './client'
import { BASE } from './urls'

export type WikiRunMode = 'incremental' | 'full' | 'lint'
export type WikiRunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled'
export type WikiPageKind = 'overview' | 'feature' | 'concept' | 'rule' | 'module' | 'component' | 'data-entity' | 'api' | 'external' | 'source'
export type WikiLinkKind = 'implements' | 'part-of' | 'depends-on' | 'uses' | 'stores' | 'exposes' | 'governs' | 'related'
export interface WikiRunStats {
  sourcesAdded?: number; sourcesChanged?: number; sourcesRemoved?: number; sourcesExcluded?: number; sourcesExtracted?: number; sourcesFailed?: number
  pagesCreated?: number; pagesUpdated?: number; pagesRemoved?: number; pages?: number; links?: number
  codeLinks?: number; implementationLinks?: number; pagesLinkedToCode?: number; withoutImplementation?: string[]; brokenLinks?: number; orphanPages?: string[]
  unresolvedCitations?: number; inputTokens?: number; outputTokens?: number
  /** Seconds spent in each stage, keyed by stage name. */
  stageSeconds?: Record<string, number>
}
export interface WikiRun {
  id: number; mode: WikiRunMode; status: WikiRunStatus; stage: string; completed: number; total: number
  createdUtc: string; startedUtc: string | null; finishedUtc: string | null; error: string | null; stats: WikiRunStats | null
  /** When the current stage started, and how many items were already done then: together they give its pace. */
  stageStartedUtc?: string | null; stageStartCompleted?: number
  /** Server time of the answer, so elapsed times do not depend on the browser's clock. */
  now?: string | null
}
export interface Wiki {
  id: number; folderId: number; folder: string; language: string; guidelines: string | null; pages: number
  canRefresh: boolean; canDelete: boolean; lastRun: WikiRun | null; refreshedUtc: string | null
  /** When the plan allows the next refresh; null when a refresh is possible now. */
  nextRefreshUtc?: string | null
}
export interface WikiPageSummary { slug: string; title: string; kind: WikiPageKind; summary: string; stale: boolean; updatedUtc: string }
export interface WikiLink { slug: string; title: string; kind: WikiPageKind; link: WikiLinkKind; note: string | null
  /** Citation (`doc:` or `repo:`) that shows the link, and whether a line of code shows it or the model stated it. */
  evidence?: string | null; origin?: 'code' | 'model'
}
export interface WikiSource { documentId: number | null; title: string; repositoryId: number | null; path: string | null }
export interface WikiPageDetail {
  wikiId: number; slug: string; title: string; kind: WikiPageKind; aliases: string[]; summary: string; content: string
  stale: boolean; updatedUtc: string; links: WikiLink[]; backlinks: WikiLink[]; sources: WikiSource[]
}
export interface WikiPageHit { slug: string; title: string; kind: WikiPageKind; summary: string; match: 'literal' | 'terms' | 'semantic'; excerpt: string | null }
export interface WikiGraphNode { id: string; label: string; kind: string; summary: string | null; degree: number }
export interface WikiGraphEdge { source: string; target: string; kind: string }
export interface WikiGraph { nodes: WikiGraphNode[]; edges: WikiGraphEdge[]; truncated: boolean }
export interface WikiStatus { pages: number; stalePages: number; sources: number; pendingSources: number; excludedSources: number }
export type WikiRunEvent = { type: 'progress' | 'completed'; run: WikiRun } | { type: 'heartbeat'; run?: WikiRun | null }
export const wikiRunActive = (run?: { status: WikiRunStatus } | null) => run?.status === 'queued' || run?.status === 'running'

const wikiPath = (id: number, rest = '') => `/api/wikis/${id}${rest}`
export const listWikis = (signal?: AbortSignal) => request<Wiki[]>('/api/wikis', { signal })
export const createWiki = (folderId: number, language?: string, guidelines?: string) =>
  request<Wiki>('/api/wikis', { method: 'POST', body: JSON.stringify({ folderId, language, guidelines }) })
export const getWikiStatus = (id: number, signal?: AbortSignal) => request<WikiStatus>(wikiPath(id, '/status'), { signal })
export const startWikiRun = (id: number, mode?: WikiRunMode) => request<WikiRun>(wikiPath(id, '/runs'), { method: 'POST', body: JSON.stringify({ mode }) })
export const cancelWikiRun = (id: number, runId: number) => request<WikiRun>(wikiPath(id, `/runs/${runId}/cancel`), { method: 'POST' })
export const listWikiPages = (id: number, filter: { kind?: string; q?: string } = {}, signal?: AbortSignal) => request<WikiPageSummary[]>(wikiPath(id, '/pages' + query(filter)), { signal })
export const getWikiPage = (id: number, slug: string, signal?: AbortSignal) => request<WikiPageDetail>(wikiPath(id, `/pages/${encodeURIComponent(slug)}`), { signal })
/** The entry document as a Markdown file: the server answers with a download named AGENTS.md. */
export const wikiOverviewUrl = (id: number) => BASE + wikiPath(id, '/AGENTS.md')
export const searchWiki = (id: number, q: string, top?: number, signal?: AbortSignal) => request<WikiPageHit[]>(wikiPath(id, '/search' + query({ q, top })), { signal })
export const getWikiGraph = (id: number, options: { center?: string; depth?: number; kinds?: string[]; includeSources?: boolean } = {}, signal?: AbortSignal) =>
  request<WikiGraph>(wikiPath(id, '/graph' + query({ center: options.center, depth: options.depth, kinds: options.kinds?.join(','), includeSources: options.includeSources })), { signal })
/** The document that currently holds a file of a connected repository. */
export const findWikiFile = (repositoryId: number, path: string, signal?: AbortSignal) =>
  request<{ documentId: number }>('/api/wikis/files' + query({ repositoryId, path }), { signal })

/** Follows a wiki run until it ends, reporting each event. Closing the stream does not stop the run on the server. */
export async function watchWikiRun(wikiId: number, runId: number, onEvent?: (event: WikiRunEvent) => void, signal?: AbortSignal): Promise<WikiRun | undefined> {
  let last: WikiRun | undefined
  for await (const event of streamEvents<WikiRunEvent>(wikiPath(wikiId, `/runs/${runId}/events`), undefined, signal, 'GET')) {
    if (event.type === 'heartbeat') continue
    if (event.run) last = event.run
    onEvent?.(event)
    if (event.type === 'completed') return event.run
  }
  return last
}
