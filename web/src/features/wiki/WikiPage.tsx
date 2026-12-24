import { useEffect, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import type { Components } from 'react-markdown'
import { ArrowLeftIcon, CodeIcon, DownloadSimpleIcon, GraphIcon } from '@phosphor-icons/react'
import { Button, Notice } from '../../components/ui'
import * as api from '../../api'
import { formatDate, messages, useI18n } from '../../i18n'
import { entrySlug, kindName, linkLabel, parseWikiHref, wikiLinksToMarkdown, wikiUrlTransform } from './wikiMarkdown'

/** The card of one page: its cited facts, its typed links with what shows them, and its sources. */
export function WikiPage({ wikiId, version, slug, around, onNavigate, onOpenDocument, onToggleAround }: {
  wikiId: number; version: string | null; slug: string
  /** The graph is drawn around this page alone. */
  around: boolean; onNavigate: (slug: string) => void
  onOpenDocument: (documentId: number) => boolean; onToggleAround: () => void
}) {
  const { t } = useI18n()
  const [page, setPage] = useState<api.WikiPageDetail | null>(null)
  const [error, setError] = useState('')
  const [citationError, setCitationError] = useState('')
  const [resolving, setResolving] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    api.getWikiPage(wikiId, slug, controller.signal)
      .then(result => { if (!controller.signal.aborted) { setPage(result); setError('') } })
      .catch(e => { if (!controller.signal.aborted) { setPage(null); setError(api.errorStatus(e) === 404 ? messages().wiki.pageMissing : api.errorMessage(e)) } })
    return () => controller.abort()
  }, [wikiId, version, slug])

  function openDocument(documentId: number) {
    setCitationError('')
    if (!onOpenDocument(documentId)) setCitationError(t.wiki.missingDocument)
  }
  async function openRepositoryFile(repositoryId: number, path: string) {
    setCitationError(''); setResolving(true)
    try { openDocument((await api.findWikiFile(repositoryId, path)).documentId) }
    catch (e) { setCitationError(api.errorStatus(e) === 404 ? t.wiki.fileMissing(path) : api.errorMessage(e)) }
    finally { setResolving(false) }
  }

  const components: Components = {
    // oxlint-disable-next-line react/no-unstable-nested-components -- link renderers need this page's navigation callbacks
    a({ href, children }) {
      const target = parseWikiHref(href)
      if (target.type === 'external') return <a href={target.url} target="_blank" rel="noopener noreferrer">{children}</a>
      if (target.type === 'unknown') return <span>{children}</span>
      const run = () => target.type === 'page' ? onNavigate(target.slug)
        : target.type === 'document' ? openDocument(target.documentId)
          : target.type === 'repository' ? void openRepositoryFile(target.repositoryId, target.path) : undefined
      return <a href={href} className={target.type === 'page' ? 'text-accent' : undefined} title={target.type === 'page' ? undefined : t.wiki.openSource} onClick={e => { e.preventDefault(); run() }}>{children}</a>
    },
  }

  return <div className="space-y-4">
    {/* Stays in view while the card scrolls: the way back and the graph are always within reach. */}
    <div className="sticky top-0 z-10 -mx-5 flex min-h-12 items-center justify-between gap-2 border-b border-line bg-canvas px-5 sm:mx-0 sm:px-0">
      {slug === entrySlug ? <>
        <span className="text-sm font-medium">{t.wiki.entryDocument}</span>
        <a href={api.wikiOverviewUrl(wikiId)} download aria-label={t.wiki.download} title={t.wiki.downloadHint}
          className="-mr-3 inline-flex min-h-11 items-center gap-2 rounded-control px-3 text-sm font-medium text-muted transition-colors hover:bg-subtle hover:text-ink"><DownloadSimpleIcon size={18} aria-hidden />AGENTS.md</a>
      </> : <>
        <Button variant="ghost" className="-ml-3 min-w-0 shrink px-3" onClick={() => onNavigate(entrySlug)}><ArrowLeftIcon size={18} aria-hidden /><span className="truncate">{t.wiki.entryDocument}</span></Button>
        <Button variant="ghost" className={`px-3 ${around ? 'bg-subtle text-ink' : ''}`} aria-pressed={around} aria-label={t.wiki.showAround} title={t.wiki.showAround} onClick={onToggleAround}><GraphIcon size={18} aria-hidden />{t.wiki.neighbourhood}</Button>
      </>}
    </div>
    {citationError && <Notice>{citationError}</Notice>}
    {resolving && <p role="status" className="text-sm text-muted">{t.wiki.lookingForFile}</p>}
    {error ? <Notice>{error}</Notice>
      : !page ? <p role="status" className="text-sm text-muted">{t.wiki.loadingPage}</p>
        : <>
          <article className="min-w-0">
            <PageHeading page={page} />
            <div className="answer text-[15px] leading-7"><ReactMarkdown urlTransform={wikiUrlTransform} components={components}>{wikiLinksToMarkdown(page.content)}</ReactMarkdown></div>
          </article>
          <PageLinks page={page} components={components} onNavigate={onNavigate} onOpenSource={source => {
            if (source.documentId != null) openDocument(source.documentId)
            else if (source.repositoryId != null && source.path) void openRepositoryFile(source.repositoryId, source.path)
          }} />
        </>}
  </div>
}

function PageHeading({ page }: { page: api.WikiPageDetail }) {
  const { t } = useI18n()
  return <header className="mb-4">
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
      {/* The bar above already names the entry document. */}
      {page.slug !== entrySlug && <span className="rounded-full bg-subtle px-2 py-0.5">{kindName(page.kind)}</span>}
      {page.stale && <span className="rounded-full border border-line px-2 py-0.5" title={t.wiki.staleTitle}>{t.wiki.stale}</span>}
      <span>{t.wiki.updated(formatDate(page.updatedUtc))}</span>
    </div>
    <h2 className="mt-1.5 font-display text-2xl leading-tight [overflow-wrap:anywhere]">{page.title}</h2>
    {page.summary && <p className="mt-1.5 text-sm leading-6 text-muted">{page.summary}</p>}
    {page.aliases.length > 0 && <p className="mt-1 text-xs text-muted">{t.wiki.aliases(page.aliases.join(', '))}</p>}
  </header>
}

/** What the page is linked to, grouped by the direction of the links, then its sources. */
function PageLinks({ page, components, onNavigate, onOpenSource }: {
  page: api.WikiPageDetail; components: Components; onNavigate: (slug: string) => void; onOpenSource: (source: api.WikiSource) => void
}) {
  const { t } = useI18n()
  const isImplementation = (link: api.WikiLink) => link.link === 'implements'
  const groups = [
    { title: t.wiki.implementation, direction: 'back', links: page.backlinks.filter(isImplementation) },
    { title: t.wiki.specification, direction: 'out', links: page.links.filter(isImplementation) },
    { title: t.wiki.links, direction: 'out', links: page.links.filter(link => !isImplementation(link)) },
    { title: t.wiki.linkedFrom, direction: 'back', links: page.backlinks.filter(link => !isImplementation(link)) },
  ] as const
  return <div role="group" aria-label={t.wiki.pageLinks} className="space-y-5 border-t border-line pt-4">
    {groups.filter(group => group.links.length > 0).map(({ title, direction, links }) => <section key={title} aria-label={title}>
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      <ul className="space-y-3">{links.map(link => <LinkRow key={`${link.link}:${link.slug}`} link={link} direction={direction} components={components} onNavigate={onNavigate} />)}</ul>
    </section>)}
    {page.sources.length > 0 && <section aria-label={t.wiki.sources}>
      <h3 className="mb-2 text-sm font-semibold">{t.wiki.sources}</h3>
      <ul className="space-y-2">{page.sources.map(source => <li key={`${source.documentId ?? ''}|${source.path ?? source.title}`}>
        <button type="button" className="text-left text-sm underline decoration-line underline-offset-4 [overflow-wrap:anywhere] hover:decoration-ink" onClick={() => onOpenSource(source)}>{source.path ?? source.title}</button>
        {source.path && source.title !== source.path && <span className="ml-2 text-xs text-muted">{source.title}</span>}
      </li>)}</ul>
    </section>}
  </div>
}

/** One typed link: the page at its other end, what the link means, and the passage or line of code that shows it. */
function LinkRow({ link, direction, components, onNavigate }: {
  link: api.WikiLink; direction: 'out' | 'back'; components: Components; onNavigate: (slug: string) => void
}) {
  const { t } = useI18n()
  return <li className="[overflow-wrap:anywhere]">
    <button type="button" className="text-left text-sm underline decoration-line underline-offset-4 hover:decoration-ink" onClick={() => onNavigate(link.slug)}>{link.title}</button>
    <span className="ml-2 text-xs text-muted">{kindName(link.kind)} · {linkLabel(link.link, direction)}</span>
    {link.note && <p className="text-xs leading-5 text-muted">{link.note}</p>}
    {link.evidence && <div className="flex flex-wrap items-center gap-x-2 text-xs leading-5 text-muted [&_a]:underline [&_a]:decoration-line [&_a]:underline-offset-4 [&_a:hover]:decoration-ink">
      <ReactMarkdown urlTransform={wikiUrlTransform} components={components}>{link.evidence}</ReactMarkdown>
      {link.origin === 'code' && <span className="inline-flex items-center gap-1" title={t.wiki.shownByCodeTitle}><CodeIcon size={14} aria-hidden />{t.wiki.shownByCode}</span>}
    </div>}
  </li>
}
