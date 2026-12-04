import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { CaretDownIcon, FilesIcon, FileTextIcon, InfoIcon, MagnifyingGlassIcon } from '@phosphor-icons/react'
import { CodePassageCard, PassageCard, SourceHeader, SourceIcon } from '../../components/PassageCard'
import { Button, Notice, Select } from '../../components/ui'
import { errorMessage, explorePassages } from '../../api'
import type { Doc, Passage } from '../../api'
import { formatNumber, useI18n } from '../../i18n'
import { documentColors, similarityOpacity } from './passageMap'

export function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>
  const start = text.toLowerCase().indexOf(query.toLowerCase())
  if (start < 0) return <>{text}</>
  return <>{text.slice(0, start)}<mark className="rounded bg-primary/15 px-0.5 text-ink">{text.slice(start, start + query.length)}</mark><Highlight text={text.slice(start + query.length)} query={query} /></>
}

/**
 * The 2D map of passages: one button per point, coloured by document and more opaque when closer to the search,
 * with its legend. Shared by Explore and the landing page demo. A `compact` map keeps its legend and `notes` in a panel
 * that a Legend button shows while hovered or focused, and keeps open once clicked.
 */
export function PassageMap({ passages, searched, selectedId, onSelect, colorOf, score, className = '', notes, compact = false }: {
  passages: Passage[]; searched: string; selectedId: number | null; onSelect: (id: number) => void
  colorOf: (documentId: number) => string; score: (passage: Passage) => string; className?: string; notes?: ReactNode; compact?: boolean
}) {
  const { t } = useI18n()
  const [pinned, setPinned] = useState(false)
  const legendId = useId()
  const legend = [...new Map(passages.map(p => [p.documentId, p.title])).entries()].toSorted(([a], [b]) => a - b)
  const selectedDocument = passages.find(p => p.id === selectedId)?.documentId
  const xs = passages.map(p => p.x), ys = passages.map(p => p.y)
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys)
  const map = <div className={`relative border-b border-l border-line bg-surface ${className}`} role="group" aria-label={t.explore.mapLabel}>
    {passages.map(p => <button key={p.id} type="button" onClick={() => onSelect(p.id)} aria-label={t.explore.pointLabel(p.title, p.index + 1, !searched || p.score == null ? null : score(p), !!searched && p.exact)} aria-pressed={selectedId === p.id} style={{ left: `${8 + (p.x - minX) / (maxX - minX || 1) * 84}%`, bottom: `${8 + (p.y - minY) / (maxY - minY || 1) * 84}%` }} className={`group absolute flex size-7 -translate-x-1/2 translate-y-1/2 items-center justify-center rounded-full hover:z-20 focus:z-20 ${selectedId === p.id ? 'z-10 ring-2 ring-ink ring-offset-1 ring-offset-surface' : ''}`}><span aria-hidden className={`flex size-4 items-center justify-center rounded-full transition-shadow ${searched && p.exact ? 'ring-1 ring-ink ring-offset-1 ring-offset-surface' : ''}`}><span className="size-2.5 rounded-full transition-opacity duration-500 motion-reduce:transition-none" style={{ backgroundColor: colorOf(p.documentId), opacity: similarityOpacity(searched ? p.score : null) }} /></span><span aria-hidden className="pointer-events-none absolute bottom-full left-1/2 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded bg-ink px-2 py-1 text-xs text-surface shadow-sm group-hover:block group-focus-visible:block">{!searched || p.score == null ? t.explore.searchToSee : score(p)}</span></button>)}
  </div>
  const key = <>
    <div id={compact ? undefined : legendId} className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted ${compact ? 'flex-col items-start' : ''}`} aria-label={compact ? undefined : t.explore.legend}>
      {legend.map(([id, title]) => <span key={id} className={`inline-flex min-w-0 items-center gap-2 ${id === selectedDocument ? 'font-medium text-ink' : ''}`}><span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: colorOf(id) }} /><span className="break-words">{title}</span></span>)}
      <span>{t.explore.selectedPassage}</span>{searched && <span>{t.explore.exactPhrase}</span>}
    </div>
    {new Set(legend.map(([id]) => colorOf(id))).size < legend.length && <p className="mt-2 text-xs text-muted">{t.explore.colorsRepeat}</p>}
    {notes}
  </>
  if (!compact) return <>{map}{key}</>
  // The legend opens above the map, over the excerpt, so the map itself stays free to click. Hovering or focusing the
  // Legend button shows it; a click keeps it open until clicked again or Escape.
  return <div className="relative">
    {map}
    <div className="group/legend absolute top-1.5 right-1.5 z-30">
      <button type="button" aria-expanded={pinned} aria-controls={legendId} onClick={() => setPinned(value => !value)}
        onKeyDown={e => { if (e.key === 'Escape') setPinned(false) }}
        className={`flex min-h-8 items-center gap-1.5 rounded-control border px-2.5 text-xs font-medium shadow-sm transition-colors ${pinned ? 'border-ink bg-ink text-surface' : 'border-line bg-surface/90 text-muted hover:text-ink'}`}>
        <InfoIcon size={14} aria-hidden />{t.explore.legendButton(legend.length)}</button>
      {/* Padding rather than a margin under the panel, so the pointer keeps the hover on its way from the button. */}
      <div id={legendId} role="region" aria-label={t.explore.legend} className={`absolute right-0 bottom-full w-80 max-w-[calc(100vw-3rem)] pb-2 ${pinned ? 'block' : 'hidden group-focus-within/legend:block group-hover/legend:block'}`}>
        <div className="thin-scroll max-h-80 overflow-y-auto rounded-control border border-line bg-surface p-4 shadow-lg">{key}</div>
      </div>
    </div>
  </div>
}

/**
 * The list of passages, in the order given, as passage cards: the rule in the document's colour on the map, then its
 * document, its score and the exact or semantic badge.
 */
export function PassageResultList({ passages, searched, selectedId, onSelect, score, colorOf, className = '' }: {
  passages: Passage[]; searched: string; selectedId: number | null; onSelect: (id: number) => void
  score: (passage: Passage) => string; colorOf?: (documentId: number) => string; className?: string
}) {
  const { t } = useI18n()
  return <div className={`space-y-2 ${className}`} aria-label={t.explore.results} tabIndex={0} role="region">{passages.map(p => <button key={p.id} type="button" onClick={() => onSelect(p.id)} aria-pressed={selectedId === p.id}
    style={colorOf ? { borderLeftColor: colorOf(p.documentId) } : undefined}
    className={`block w-full rounded-control border-l-2 py-3 pr-3 pl-3.5 text-left transition-colors ${colorOf ? '' : 'border-accent'} ${selectedId === p.id ? 'bg-primary/5 ring-1 ring-inset ring-primary' : 'bg-surface hover:bg-subtle'}`}>
    <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[11px] text-muted">
      {searched && <span className={`rounded px-1.5 py-0.5 font-medium ${p.exact ? 'bg-primary/10 text-primary' : 'bg-secondary/10 text-secondary'}`}>{p.exact ? t.explore.exactBadge : t.explore.semanticBadge}</span>}
      <span className="inline-flex min-w-0 items-center gap-1.5 font-medium break-words"><SourceIcon name={p.title} size={14} />{p.title}</span><span className="ml-auto">{score(p)}</span>
    </div>
    <p className="line-clamp-3 text-sm leading-6"><Highlight text={p.content} query={searched} /></p>
  </button>)}</div>
}

/**
 * The selected passage in full, under its document: a passage card with the searched words highlighted and its rule in
 * the document's colour on the map, or the numbered lines of a file split on line ends.
 */
export function PassageExcerpt({ passage, searched, label, color, large = false }: { passage: Passage; searched: string; label: string; color: string; large?: boolean }) {
  return <div className="space-y-2">
    <SourceHeader title={passage.title} className={large ? 'text-sm' : ''} />
    {passage.firstLine != null
      ? <CodePassageCard content={passage.content} firstLine={passage.firstLine} large={large} />
      : <PassageCard label={label} color={color} large={large}><span className="whitespace-pre-wrap"><Highlight text={passage.content} query={searched} /></span></PassageCard>}
  </div>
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
  const colorIds = [...new Set([...documents.map(d => d.id), ...passages.map(p => p.documentId)])].toSorted((a, b) => a - b)
  const documentColor = (id: number) => documentColors[colorIds.indexOf(id) % documentColors.length]
  const score = (p: Passage) => !searched || p.score == null ? t.explore.passage(p.index + 1) : t.explore.similarity(formatNumber(p.score, { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
  // The excerpt always names its passage, and its similarity once searched.
  const excerptLabel = (p: Passage) => !searched || p.score == null ? t.explore.passage(p.index + 1) : `${t.explore.passage(p.index + 1)} · ${score(p)}`
  return <section className="min-h-0 flex-1 overflow-y-auto px-5 py-8 sm:px-10 xl:flex xl:flex-col xl:overflow-hidden" aria-labelledby="explore-title">
    <h1 id="explore-title" className="font-display text-4xl tracking-tight">{t.explore.title}</h1>
    <p className="mt-2 text-sm leading-6 text-muted">{t.explore.intro}</p>
    {scopeLabel && <p className="mt-2 break-words text-xs text-muted">{t.explore.sources(scopeLabel)}</p>}
    <form className="my-7 grid xl:my-5 grid-cols-[minmax(0,1fr)_auto] items-stretch gap-3 sm:flex sm:flex-wrap" onSubmit={e => { e.preventDefault(); void search(query, documentId) }}>
      <div className="relative col-span-2 min-w-0 sm:min-w-48 sm:flex-1"><MagnifyingGlassIcon size={20} className="absolute top-4 left-3.5 text-muted" aria-hidden /><input aria-label={t.explore.searchLabel} className="field pl-11" placeholder={t.explore.searchPlaceholder} value={query} maxLength={2000} onChange={e => setQuery(e.target.value)} /></div>
      <Select className="sm:w-60" label={t.explore.filter} value={documentId} onValueChange={next => { setDocumentId(next); void search(query, next) }} searchable searchPlaceholder={t.explore.searchDocuments} options={[{ value: '', label: t.explore.allDocuments, icon: <FilesIcon size={19} /> }, ...documents.map(d => ({ value: String(d.id), label: d.title, description: t.common.passages(d.chunks), icon: <FileTextIcon size={19} /> }))]} />
      <Button type="submit" busy={busy}>{t.common.search}</Button>
    </form>
    {error && <Notice>{error}</Notice>}
    {busy && <p role="status" className={passages.length ? 'mb-4 text-sm text-muted' : 'py-12 text-muted'}>{passages.length ? t.explore.calculating : t.explore.loadingMap}</p>}
    {!busy && !error && !passages.length ? <div className="py-12"><h2 className="text-lg font-semibold">{t.explore.emptyTitle}</h2><p className="mt-2 text-sm text-muted">{t.explore.emptyText}</p></div> : passages.length > 0 && <>
      {total > passages.length && <p className="mb-4 text-sm text-muted xl:text-xs xl:leading-5">{t.explore.sample(passages.length, total)}</p>}
      <div className="grid gap-8 xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] xl:grid-rows-[minmax(0,1fr)]">
        <div className="thin-scroll order-1 min-w-0 xl:order-2 xl:flex xl:min-h-0 xl:flex-col xl:overflow-y-auto xl:border-l xl:border-line xl:pl-7">
          {/* The selected excerpt comes first and takes the room; the map below is a small cue of where it sits. */}
          {selected && <article className="min-w-0 xl:flex xl:min-h-[12rem] xl:flex-1 xl:flex-col">
            <div className="relative flex min-h-11 shrink-0 items-center pr-8 xl:min-h-0 xl:pr-0"><h2 className="font-display text-2xl">{t.explore.excerptTitle}</h2><button type="button" aria-label={t.explore.toggleExcerpt} className="absolute inset-0 flex w-full items-center justify-end rounded-control xl:hidden" aria-expanded={excerptExpanded} aria-controls={excerptId} onClick={() => setExcerptExpanded(value => !value)}><CaretDownIcon size={20} aria-hidden className={excerptExpanded ? 'rotate-180' : ''} /></button></div>
            <div id={excerptId} className={`${excerptExpanded ? 'block' : 'hidden'} thin-scroll xl:block xl:min-h-0 xl:flex-1 xl:overflow-y-auto`} tabIndex={0} role="region" aria-label={t.explore.excerptContent}>
              <div className="my-3 p-0.5"><PassageExcerpt passage={selected} searched={searched} label={excerptLabel(selected)} color={documentColor(selected.documentId)} large /></div>
            </div>
          </article>}
          <section className={`min-w-0 xl:shrink-0 ${selected ? 'mt-5 border-t border-line pt-4' : ''}`}>
          <div className="relative flex min-h-11 items-center pr-8 xl:min-h-0 xl:pr-0"><h2 className="font-display text-lg">{t.explore.mapTitle}</h2><button type="button" aria-label={t.explore.toggleMap} className="absolute inset-0 flex w-full items-center justify-end rounded-control xl:hidden" aria-expanded={mapExpanded} aria-controls={mapId} onClick={() => setMapExpanded(value => !value)}><CaretDownIcon size={20} aria-hidden className={mapExpanded ? 'rotate-180' : ''} /></button></div>
          <div id={mapId} className={`mt-2 ${mapExpanded ? 'block' : 'hidden xl:block'}`}>
            <PassageMap passages={passages} searched={searched} selectedId={selectedId} onSelect={selectPassage} colorOf={documentColor} score={score}
              className="h-36 xl:h-[clamp(7rem,16dvh,10rem)]" compact notes={<>
                <p className="mt-3 text-xs leading-5 text-muted">{t.explore.mapHelp}</p>
                {searched && <p className="mt-2 text-xs text-muted">{t.explore.opaque}</p>}
                <p className="mt-2 text-xs leading-5 text-muted">{t.explore.pca}</p>
              </>} />
          </div>
          </section>
        </div>
        <div className="order-2 min-w-0 xl:order-1 xl:flex xl:min-h-0 xl:flex-col">
          <h2 className="break-words font-display text-2xl">{searched ? t.explore.resultsFor(searched) : t.explore.indexedPassages}</h2>
          <p className="mt-2 text-xs text-muted">{t.explore.count(passages.length)}{searched && t.explore.matches(passages.filter(p => p.exact).length)}</p>
          <PassageResultList passages={sorted} searched={searched} selectedId={selectedId} onSelect={selectPassage} score={score} colorOf={documentColor} className="thin-scroll mt-5 max-h-[65vh] overflow-y-auto p-0.5 xl:min-h-0 xl:max-h-none xl:flex-1" />
        </div>
      </div>
    </>}
  </section>
}
