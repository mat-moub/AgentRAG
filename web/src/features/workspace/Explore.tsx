import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { CaretDownIcon, FilesIcon, FileTextIcon, MagnifyingGlassIcon } from '@phosphor-icons/react'
import { Button, Notice, Select } from '../../components/ui'
import { errorMessage, explorePassages } from '../../api'
import type { Doc, Passage } from '../../api'
import { formatNumber, useI18n } from '../../i18n'

const documentColors = ['blue', 'teal', 'purple', 'terracotta', 'ochre', 'deep-teal', 'mauve', 'olive'].map(name => `var(--color-chart-${name})`)

function similarityOpacity(score: number | null) {
  return score == null || !Number.isFinite(score) ? 1 : 0.35 + 0.65 * Math.max(0, Math.min(1, score))
}

function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>
  const start = text.toLowerCase().indexOf(query.toLowerCase())
  if (start < 0) return <>{text}</>
  return <>{text.slice(0, start)}<mark className="rounded bg-primary/15 px-0.5 text-ink">{text.slice(start, start + query.length)}</mark><Highlight text={text.slice(start + query.length)} query={query} /></>
}

export function Explore({ documents, folderId, scopeLabel }: { documents: Doc[]; folderId?: number; scopeLabel?: string }) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [searched, setSearched] = useState('')
  const [documentId, setDocumentId] = useState('')
  const [passages, setPassages] = useState<Passage[]>([])
  const [total, setTotal] = useState(0)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [mapExpanded, setMapExpanded] = useState(true)
  const [excerptExpanded, setExcerptExpanded] = useState(true)
  const mapId = useId()
  const excerptId = useId()
  const request = useRef<AbortController | null>(null)
  const loadedFilter = useRef('')
  function selectPassage(id: number) {
    setSelectedId(id)
    setExcerptExpanded(true)
  }
  const search = useCallback(async (text: string, filter: string) => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const sameFilter = filter === loadedFilter.current
    setBusy(true); setError(''); setSearched('')
    setPassages(current => sameFilter ? current.map(p => ({ ...p, score: null, exact: false })) : [])
    if (!sameFilter) { setTotal(0); setSelectedId(null) }
    try {
      const result = await explorePassages(text, filter ? Number(filter) : undefined, controller.signal, folderId)
      if (controller.signal.aborted) return
      loadedFilter.current = filter
      setPassages(result.passages); setTotal(result.total); setSearched(text.trim())
      setSelectedId(result.passages.toSorted((a, b) => (b.score ?? 0) - (a.score ?? 0))[0]?.id ?? null)
    } catch (e) { if (!controller.signal.aborted) { setPassages([]); setTotal(0); setSelectedId(null); setError(errorMessage(e)) } }
    finally { if (!controller.signal.aborted) setBusy(false) }
  }, [folderId])
  // Defer the initial load so React's development-only setup/cleanup cycle does not start an immediately aborted request.
  useEffect(() => {
    const timer = window.setTimeout(() => { void search('', '') }, 0)
    return () => { window.clearTimeout(timer); request.current?.abort() }
  }, [search])
  const sorted = passages.toSorted((a, b) => (b.score ?? 0) - (a.score ?? 0))
  const selected = passages.find(p => p.id === selectedId)
  const legend = [...new Map(passages.map(p => [p.documentId, p.title])).entries()].toSorted(([a], [b]) => a - b)
  const colorIds = [...new Set([...documents.map(d => d.id), ...passages.map(p => p.documentId)])].toSorted((a, b) => a - b)
  const documentColor = (id: number) => documentColors[colorIds.indexOf(id) % documentColors.length]
  const xs = passages.map(p => p.x), ys = passages.map(p => p.y)
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys)
  const score = (p: Passage) => !searched || p.score == null ? t.explore.passage(p.index + 1) : t.explore.similarity(formatNumber(p.score, { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
  return <section className="min-h-0 flex-1 overflow-y-auto px-5 py-8 sm:px-10 xl:flex xl:flex-col xl:overflow-hidden" aria-labelledby="explore-title">
    <h1 id="explore-title" className="font-display text-4xl tracking-tight">{t.explore.title}</h1>
    <p className="mt-2 text-sm leading-6 text-muted">{t.explore.intro}</p>
    {scopeLabel && <p className="mt-2 break-words text-xs text-muted">{t.explore.sources(scopeLabel)}</p>}
    <form className="my-7 grid grid-cols-[minmax(0,1fr)_auto] items-stretch gap-3 sm:flex sm:flex-wrap" onSubmit={e => { e.preventDefault(); void search(query, documentId) }}>
      <div className="relative col-span-2 min-w-0 sm:min-w-48 sm:flex-1"><MagnifyingGlassIcon size={20} className="absolute top-4 left-3.5 text-muted" aria-hidden /><input aria-label={t.explore.searchLabel} className="field pl-11" placeholder={t.explore.searchPlaceholder} value={query} maxLength={2000} onChange={e => setQuery(e.target.value)} /></div>
      <Select className="sm:w-60" label={t.explore.filter} value={documentId} onValueChange={next => { setDocumentId(next); void search(query, next) }} searchable searchPlaceholder={t.explore.searchDocuments} options={[{ value: '', label: t.explore.allDocuments, icon: <FilesIcon size={19} /> }, ...documents.map(d => ({ value: String(d.id), label: d.title, description: t.common.passages(d.chunks), icon: <FileTextIcon size={19} /> }))]} />
      <Button type="submit" busy={busy}>{t.common.search}</Button>
    </form>
    {error && <Notice>{error}</Notice>}
    {busy && <p role="status" className={passages.length ? 'mb-4 text-sm text-muted' : 'py-12 text-muted'}>{passages.length ? t.explore.calculating : t.explore.loadingMap}</p>}
    {!busy && !error && !passages.length ? <div className="py-12"><h2 className="text-lg font-semibold">{t.explore.emptyTitle}</h2><p className="mt-2 text-sm text-muted">{t.explore.emptyText}</p></div> : passages.length > 0 && <>
      {total > passages.length && <p className="mb-4 text-sm text-muted">{t.explore.sample(passages.length, total)}</p>}
      <div className="grid gap-8 xl:min-h-0 xl:flex-1 xl:grid-cols-2 xl:grid-rows-[minmax(0,1fr)]">
        <div className="order-1 min-w-0 xl:order-2 xl:flex xl:min-h-0 xl:flex-col xl:border-l xl:border-line xl:pl-7">
          <section className="xl:max-h-[60%] xl:shrink-0 xl:overflow-y-auto">
          <div className="relative flex min-h-11 items-center pr-8 xl:min-h-0 xl:pr-0"><h2 className="font-display text-2xl">{t.explore.mapTitle}</h2><button type="button" aria-label={t.explore.toggleMap} className="absolute inset-0 flex w-full items-center justify-end rounded-control xl:hidden" aria-expanded={mapExpanded} aria-controls={mapId} onClick={() => setMapExpanded(value => !value)}><CaretDownIcon size={20} aria-hidden className={mapExpanded ? 'rotate-180' : ''} /></button></div>
          <div id={mapId} className={mapExpanded ? 'block' : 'hidden xl:block'}>
          <p className="mt-2 text-xs leading-5 text-muted">{t.explore.mapHelp}</p>
          <div className="relative my-5 h-80 border-b border-l border-line bg-surface xl:h-[clamp(10rem,25dvh,20rem)]" role="group" aria-label={t.explore.mapLabel}>
            {passages.map(p => <button key={p.id} type="button" onClick={() => selectPassage(p.id)} aria-label={t.explore.pointLabel(p.title, p.index + 1, !searched || p.score == null ? null : score(p), !!searched && p.exact)} aria-pressed={selectedId === p.id} style={{ left: `${8 + (p.x - minX) / (maxX - minX || 1) * 84}%`, bottom: `${8 + (p.y - minY) / (maxY - minY || 1) * 84}%` }} className={`group absolute flex size-7 -translate-x-1/2 translate-y-1/2 items-center justify-center rounded-full hover:z-20 focus:z-20 ${selectedId === p.id ? 'z-10 ring-2 ring-ink ring-offset-1 ring-offset-surface' : ''}`}><span aria-hidden className={`flex size-4 items-center justify-center rounded-full ${searched && p.exact ? 'ring-1 ring-ink ring-offset-1 ring-offset-surface' : ''}`}><span className="size-2.5 rounded-full transition-opacity motion-reduce:transition-none" style={{ backgroundColor: documentColor(p.documentId), opacity: similarityOpacity(searched ? p.score : null) }} /></span><span aria-hidden className="pointer-events-none absolute bottom-full left-1/2 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded bg-ink px-2 py-1 text-xs text-surface shadow-sm group-hover:block group-focus-visible:block">{!searched || p.score == null ? t.explore.searchToSee : score(p)}</span></button>)}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted" aria-label={t.explore.legend}>{legend.map(([id, title]) => <span key={id} className="inline-flex min-w-0 items-center gap-2"><span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: documentColor(id) }} /><span className="break-words">{title}</span></span>)}<span>{t.explore.selectedPassage}</span>{searched && <span>{t.explore.exactPhrase}</span>}</div>
          {new Set(legend.map(([id]) => documentColor(id))).size < legend.length && <p className="mt-2 text-xs text-muted">{t.explore.colorsRepeat}</p>}
          {searched && <p className="mt-2 text-xs text-muted">{t.explore.opaque}</p>}
          <p className="mt-4 text-xs leading-5 text-muted">{t.explore.pca}</p>
          </div>
          </section>
          {selected && <article className="mt-7 min-w-0 border-t border-line pt-5 xl:flex xl:min-h-0 xl:flex-1 xl:flex-col">
            <div className="relative flex min-h-11 shrink-0 items-center pr-8 xl:min-h-0 xl:pr-0"><h3 className="font-display text-xl">{t.explore.excerptTitle}</h3><button type="button" aria-label={t.explore.toggleExcerpt} className="absolute inset-0 flex w-full items-center justify-end rounded-control xl:hidden" aria-expanded={excerptExpanded} aria-controls={excerptId} onClick={() => setExcerptExpanded(value => !value)}><CaretDownIcon size={20} aria-hidden className={excerptExpanded ? 'rotate-180' : ''} /></button></div>
            <div id={excerptId} className={`${excerptExpanded ? 'block' : 'hidden'} xl:block xl:min-h-0 xl:flex-1 xl:overflow-y-auto`} tabIndex={0} role="region" aria-label={t.explore.excerptContent}>
              <p className="my-3 break-words text-xs text-muted">{selected.title} · {t.explore.passage(selected.index + 1)} · {score(selected)}</p><p className="whitespace-pre-wrap text-sm leading-7 [overflow-wrap:anywhere]"><Highlight text={selected.content} query={searched} /></p>
            </div>
          </article>}
        </div>
        <div className="order-2 min-w-0 xl:order-1 xl:flex xl:min-h-0 xl:flex-col">
          <h2 className="break-words font-display text-2xl">{searched ? t.explore.resultsFor(searched) : t.explore.indexedPassages}</h2>
          <p className="mt-2 text-xs text-muted">{t.explore.count(passages.length)}{searched && t.explore.matches(passages.filter(p => p.exact).length)}</p>
          <div className="mt-5 max-h-[65vh] overflow-y-auto xl:min-h-0 xl:max-h-none xl:flex-1" aria-label={t.explore.results} tabIndex={0} role="region">{sorted.map(p => <button key={p.id} type="button" onClick={() => selectPassage(p.id)} aria-pressed={selectedId === p.id} className={`block w-full border-b border-line p-4 text-left transition-colors hover:bg-subtle ${selectedId === p.id ? 'rounded-control bg-primary/5 ring-1 ring-inset ring-primary' : ''}`}>
            <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-muted">{searched && <span className={`rounded px-2 py-1 font-medium ${p.exact ? 'bg-primary/10 text-primary' : 'bg-secondary/10 text-secondary'}`}>{p.exact ? t.explore.exactBadge : t.explore.semanticBadge}</span>}<span className="break-words">{p.title}</span><span className="ml-auto">{score(p)}</span></div>
            <p className="line-clamp-3 text-sm leading-7"><Highlight text={p.content} query={searched} /></p>
          </button>)}</div>
        </div>
      </div>
    </>}
  </section>
}
