import { useEffect, useState } from 'react'
import { ArrowRightIcon, MagnifyingGlassIcon, XIcon } from '@phosphor-icons/react'
import { Button, IconButton, Notice } from '../../components/ui'
import * as api from '../../api'
import { useI18n } from '../../i18n'
import { kindGroupLabel, kindName, kindOrder } from './wikiMarkdown'

function Stale() {
  const { t } = useI18n()
  return <span className="rounded-full border border-line px-2 py-0.5 text-xs text-muted" title={t.wiki.staleTitle}>{t.wiki.stale}</span>
}

/** The wiki index grouped by page kind, with a literal and semantic search over the pages. */
export function WikiBrowser({ wikiId, version, onOpen }: { wikiId: number; version: string | null; onOpen: (slug: string) => void }) {
  const { t } = useI18n()
  const [pages, setPages] = useState<api.WikiPageSummary[] | null>(null)
  const [error, setError] = useState('')
  const [text, setText] = useState('')
  const [hits, setHits] = useState<api.WikiPageHit[] | null>(null)
  const [searching, setSearching] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    api.listWikiPages(wikiId, {}, controller.signal)
      .then(result => { if (!controller.signal.aborted) { setPages(result ?? []); setError('') } })
      .catch(e => { if (!controller.signal.aborted) setError(api.errorMessage(e)) })
    return () => controller.abort()
  }, [wikiId, version])

  async function search() {
    const q = text.trim()
    if (!q) { setHits(null); return }
    setSearching(true); setError('')
    try { setHits((await api.searchWiki(wikiId, q, 20)) ?? []) }
    catch (e) { setError(api.errorMessage(e)) }
    finally { setSearching(false) }
  }

  const groups = kindOrder.map(kind => ({ kind, pages: (pages ?? []).filter(page => page.kind === kind) })).filter(group => group.pages.length)
  const matchLabel = { literal: t.wiki.exactMatch, terms: t.wiki.termsMatch, semantic: t.wiki.semanticMatch }

  return <div className="max-w-4xl space-y-6">
    <form role="search" className="flex gap-2" onSubmit={e => { e.preventDefault(); void search() }}>
      <div className="relative min-w-0 flex-1">
        <MagnifyingGlassIcon size={18} aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted" />
        <input id="wiki-search" aria-label={t.wiki.searchLabel} className="field px-10.5" value={text} maxLength={300} placeholder={t.wiki.searchPlaceholder} onChange={e => { setText(e.target.value); if (!e.target.value.trim()) setHits(null) }} />
        {hits && <IconButton label={t.wiki.clearSearch} className="absolute top-1/2 right-0 -translate-y-1/2" onClick={() => { setText(''); setHits(null) }}><XIcon size={18} aria-hidden /></IconButton>}
      </div>
      <Button type="submit" variant={text.trim() ? 'primary' : 'secondary'} className="min-h-12 px-3.5" aria-label={t.common.search} busy={searching} disabled={!text.trim()}>
        {!searching && <ArrowRightIcon size={18} aria-hidden className="sm:hidden" />}<span className="hidden sm:inline">{t.common.search}</span></Button>
    </form>
    {error && <Notice>{error}</Notice>}
    {hits ? <section aria-label={t.wiki.results}>
      <h3 className="mb-2 text-sm font-semibold">{hits.length ? t.wiki.resultCount(hits.length) : t.wiki.noMatch}</h3>
      <ul className="divide-y divide-line">{hits.map(hit => <li key={hit.slug} className="py-3">
        <button type="button" className="block w-full text-left" onClick={() => onOpen(hit.slug)}>
          <span className="flex flex-wrap items-center gap-2"><span className="font-medium underline decoration-line underline-offset-4">{hit.title}</span>
            <span className="rounded-full bg-subtle px-2 py-0.5 text-xs text-muted">{kindName(hit.kind)}</span>
            <span className={`rounded-full border px-2 py-0.5 text-xs ${hit.match === 'semantic' ? 'border-secondary text-secondary' : 'border-primary text-primary'}`}>{matchLabel[hit.match]}</span></span>
          <span className="mt-1 block text-sm leading-6 text-muted">{hit.summary}</span>
          {hit.excerpt && <span className="mt-1 block border-l-2 border-line pl-3 text-sm leading-6 break-words">{hit.excerpt}</span>}
        </button>
      </li>)}</ul>
    </section> : pages === null && !error ? <p role="status" className="text-sm text-muted">{t.wiki.loadingPages}</p>
      : !groups.length ? <p className="text-sm leading-6 text-muted">{t.wiki.noPages}</p>
        : groups.map(group => <section key={group.kind} aria-labelledby={`wiki-kind-${group.kind}`}>
          <h3 id={`wiki-kind-${group.kind}`} className="mb-1 text-sm font-semibold">{kindGroupLabel(group.kind)} <span className="font-normal text-muted">({group.pages.length})</span></h3>
          <ul className="divide-y divide-line">{group.pages.map(page => <li key={page.slug}>
            <button type="button" className="block w-full py-2.5 text-left" onClick={() => onOpen(page.slug)}>
              <span className="flex flex-wrap items-center gap-2"><span className="font-medium underline decoration-line underline-offset-4">{page.title}</span>{page.stale && <Stale />}</span>
              {page.summary && <span className="mt-0.5 block text-sm leading-6 text-muted">{page.summary}</span>}
            </button>
          </li>)}</ul>
        </section>)}
  </div>
}
