import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  ArrowRightIcon, BookOpenTextIcon, DatabaseIcon, FileMagnifyingGlassIcon, GitBranchIcon, MagnifyingGlassIcon,
  PlugsConnectedIcon, QuotesIcon, ScissorsIcon, TreeStructureIcon, UploadSimpleIcon,
} from '@phosphor-icons/react'
import { publicPageUrl } from '../../api'
import { formatNumber, useI18n } from '../../i18n'
import { kindName } from '../wiki/wikiMarkdown'
import { sampleNeighbours, samplePage, sampleWiki } from './sampleWiki'

const reducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * True once the element has scrolled into view. Without IntersectionObserver (tests, old browsers) or with reduced
 * motion, content is shown at once: an animation never decides whether something can be read.
 */
function useInView<T extends Element>() {
  const ref = useRef<T>(null)
  const [inView, setInView] = useState(() => typeof IntersectionObserver === 'undefined' || reducedMotion())
  useEffect(() => {
    if (inView || !ref.current) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setInView(true); observer.disconnect() }
    }, { threshold: 0.2 })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [inView])
  return [ref, inView] as const
}

/** Fades and lifts its content in when it scrolls into view; `delay` staggers siblings. */
function Reveal({ children, delay = 0, className = '' }: { children: ReactNode; delay?: number; className?: string }) {
  const [ref, inView] = useInView<HTMLDivElement>()
  return <div ref={ref} className={`reveal ${inView ? 'reveal-in' : ''} ${className}`} style={{ transitionDelay: `${delay}ms` }}>{children}</div>
}

/** Counts up to a number once in view. Screen readers get the final value only. */
function CountUp({ value, suffix = '', prefix = '' }: { value: number; suffix?: string; prefix?: string }) {
  const [ref, inView] = useInView<HTMLSpanElement>()
  const [shown, setShown] = useState(0)
  // Without animation the final value is shown at once, derived here rather than set from the effect.
  const instant = reducedMotion() || typeof requestAnimationFrame === 'undefined'
  useEffect(() => {
    if (!inView || instant) return
    let frame = 0
    const start = performance.now()
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / 1100)
      setShown(Math.round(value * (1 - Math.pow(1 - progress, 3))))
      if (progress < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [inView, instant, value])
  return <span ref={ref}><span aria-hidden="true">{prefix}{instant ? value : shown}{suffix}</span><span className="sr-only">{prefix}{value}{suffix}</span></span>
}

// Figures only: their labels are in the dictionaries, in the same order.
const highlights = [
  { value: 35, prefix: '~', suffix: '%' },
  { value: 0, prefix: '', suffix: '' },
  { value: 1, prefix: '', suffix: 'call' },
  { value: 3, prefix: '~', suffix: '×' },
]

/** Per approach, which of the 9 facts of a complete answer it found, each checked against the source code. */
const benchmark = [
  { tokens: 13_000, noise: 0, found: [1, 1, 1, 1, 1, 1, 1, 1, 1], ours: true },
  { tokens: 20_000, noise: 365, found: [1, 1, 1, 1, 1, 1, 1, 1, 1] },
  { tokens: 7_000, noise: 0, found: [0, 0, 0, 1, 0, 1, 0, 1, 0] },
  { tokens: 5_500, noise: 0, found: [0, 0, 0, 0, 0, 0, 0, 1, 0] },
].map(row => {
  const count = row.found.filter(Boolean).length
  return { ...row, count, perFact: Math.round(row.tokens / count) }
})

const thousands = (value: number) => `${formatNumber(value / 1000, { maximumFractionDigits: 1 })}k`

/**
 * Precision and cost side by side: facts found (higher is better) and tokens read (lower is better), on one scale up to
 * the most expensive approach.
 * The cheap approaches are cheap because they stop short: their missing facts and hatched bars say so.
 */
function BenchmarkComparison() {
  const { t } = useI18n()
  const facts = t.landing.facts
  const rows = benchmark.map((row, index) => ({ ...row, ...t.landing.approaches[index] }))
  const [ref, inView] = useInView<HTMLDivElement>()
  // The bar scale is the most expensive approach: 20k tokens fills the bar.
  const maxTokens = Math.max(...benchmark.map(row => row.tokens))
  return <div ref={ref}>
    <div className="hidden grid-cols-[minmax(0,11rem)_1fr_1fr] gap-6 pb-3 text-xs text-muted sm:grid">
      <span />
      <span>{t.landing.completenessHeader} <strong className="font-medium text-ink">{t.landing.higherBetter}</strong></span>
      <span>{t.landing.effortHeader} <strong className="font-medium text-ink">{t.landing.lowerBetter}</strong></span>
    </div>
    <ol className="divide-y divide-line border-y border-line" aria-label={t.landing.benchmarkList}>
      {rows.map((row, index) => {
        const complete = row.count === facts.length
        return <li key={row.name} className={`grid gap-3 py-4 sm:grid-cols-[minmax(0,11rem)_1fr_1fr] sm:items-center sm:gap-6 ${row.ours ? 'benchmark-ours' : ''}`}>
          <div>
            <p className={`font-semibold ${row.ours ? 'text-accent' : ''}`}>{row.name}</p>
            <p className="text-xs text-muted">{row.how}</p>
          </div>
          <div>
            <p className="mb-1 text-xs text-muted sm:hidden">{t.landing.completenessShort}</p>
            <div className="flex items-center gap-3">
              <div className="flex flex-1 gap-1" aria-hidden="true">
                {/* A missing fact is a dashed red cell, so an incomplete answer shows at a glance. */}
                {row.found.map((hit, fact) => <span key={facts.at(fact)} className={`benchmark-fact h-3 flex-1 rounded-[3px] ${hit
                  ? (row.ours ? 'bg-accent' : 'bg-ink/55')
                  : 'border border-dashed border-danger/70 bg-danger-surface'}`}
                  style={{ transitionDelay: `${index * 120 + fact * 45}ms`, opacity: inView ? 1 : 0, transform: inView ? 'none' : 'scaleY(0.2)' }} />)}
              </div>
              <span className={`w-10 text-right text-sm tabular-nums ${row.ours ? 'font-semibold' : complete ? '' : 'font-semibold text-danger'}`}>{row.count}/{facts.length}</span>
            </div>
            {!complete && <p className="mt-1 text-xs text-danger">{t.landing.incomplete(facts.length - row.count)}</p>}
          </div>
          <div>
            <p className="mb-1 text-xs text-muted sm:hidden">{t.landing.effortShort}</p>
            <div className="flex items-center gap-3">
              <div className="h-3 flex-1 overflow-hidden rounded-full bg-subtle" aria-hidden="true">
                {/* An incomplete answer is hatched: it reads less only because it stops short. */}
                <div className={`benchmark-bar h-full rounded-full ${row.ours ? 'bg-accent' : complete ? 'bg-ink/45' : 'benchmark-bar-incomplete'}`}
                  style={{ width: inView ? `${row.tokens / maxTokens * 100}%` : '0%', transitionDelay: `${index * 120}ms` }} />
              </div>
              <span className={`w-12 text-right text-sm tabular-nums ${row.ours ? 'font-semibold' : ''}`}>{thousands(row.tokens)}</span>
            </div>
            <p className={`mt-1 text-xs tabular-nums ${complete ? 'text-muted' : 'text-danger'}`}>{complete
              ? `${t.landing.perFact(thousands(row.perFact))} · ${row.noise ? t.landing.irrelevant(row.noise) : t.landing.nothingIrrelevant}`
              : t.landing.stopsShort}</p>
          </div>
          <span className="sr-only">{t.landing.rowSummary({ name: row.name, found: row.count, total: facts.length, complete, tokens: row.tokens, perFact: row.perFact, noise: row.noise })}</span>
        </li>
      })}
    </ol>
    <details className="mt-4 text-sm">
      <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium underline decoration-line underline-offset-4">{t.landing.seeFacts(facts.length)}</summary>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[34rem] text-left text-xs">
          <thead><tr className="border-b border-line text-muted"><th className="py-2 pr-3 font-medium">{t.landing.factHeader}</th>{rows.map(row => <th key={row.name} className="px-2 py-2 text-center font-medium">{row.name}</th>)}</tr></thead>
          <tbody>{facts.map((fact, index) => <tr key={fact} className="border-b border-line/70">
            <td className="py-2 pr-3">{fact}</td>
            {rows.map(row => <td key={row.name} className={`px-2 py-2 text-center ${row.found.at(index) ? (row.ours ? 'font-semibold text-accent' : '') : 'text-muted'}`}>{row.found.at(index) ? '✓' : '–'}<span className="sr-only">{row.found.at(index) ? t.landing.found : t.landing.missing}</span></td>)}
          </tr>)}</tbody>
        </table>
      </div>
    </details>
  </div>
}

// Icons of the indexing steps and of the search ladder, in the order of their texts in the dictionaries.
const indexingIcons = [UploadSimpleIcon, ScissorsIcon, DatabaseIcon, TreeStructureIcon]
const ladderIcons = [BookOpenTextIcon, FileMagnifyingGlassIcon, MagnifyingGlassIcon, QuotesIcon, ArrowRightIcon]

// The graph library is large: it is only downloaded when the wiki section is reached, never for the sign-in form.
const WikiGraph = lazy(() => import('../wiki/WikiGraph').then(module => ({ default: module.WikiGraph })))

/** A live, explorable graph of a real wiki: hover a page to see its links, select one to list them. */
function SampleWikiGraph() {
  const { t } = useI18n()
  const [ref, inView] = useInView<HTMLDivElement>()
  const [selected, setSelected] = useState('simulation-lmnp')
  const page = samplePage(selected)
  // Implementation links first: they are what joins the documentation to the code.
  const neighbours = sampleNeighbours(selected).toSorted((a, b) => Number(b.kind === 'implements') - Number(a.kind === 'implements')).slice(0, 8)
  const total = sampleNeighbours(selected).length
  // The graph draws on a canvas sized by a ResizeObserver; where those are missing, the picture of a real wiki stands in.
  const canDraw = typeof ResizeObserver !== 'undefined' && typeof IntersectionObserver !== 'undefined'
  return <div ref={ref} className="grid gap-5 lg:grid-cols-[3fr_1fr]">
    <div className="min-w-0">
      {!canDraw && <img src="/images/preview-wiki.png" alt={t.landing.wikiImageAlt} className="w-full rounded-panel border border-line bg-surface object-contain p-4" loading="lazy" />}
      {canDraw && inView && <Suspense fallback={<p role="status" className="flex h-[28rem] items-center justify-center rounded-panel border border-line bg-surface text-sm text-muted">{t.landing.loadingExample}</p>}>
        <WikiGraph sample={sampleWiki} version={null} center={null} onCenterChange={() => {}} onOpenPage={setSelected} />
      </Suspense>}
    </div>
    <aside aria-live="polite" className="h-fit rounded-panel border border-line bg-surface p-5">
      <p className="eyebrow">{t.landing.selectedPage}</p>
      {page && <>
        <h3 className="mt-3 text-lg font-semibold break-words">{page.label}</h3>
        <p className="mt-1 text-xs text-muted">{kindName(page.kind)} · {t.landing.links(total)}</p>
        <ul className="mt-3 space-y-2 text-sm">
          {neighbours.map(({ page: other, kind, outgoing }) => <li key={`${kind}-${other.id}`}>
            <span className="block text-xs text-muted">{t.landing.linkPhrases[kind]?.[outgoing ? 0 : 1] ?? kind}</span>
            <button type="button" className="text-left font-medium break-words underline decoration-line underline-offset-4 hover:decoration-ink" onClick={() => setSelected(other.id)}>{other.label}</button>
            <span className="text-xs text-muted"> · {kindName(other.kind)}</span>
          </li>)}
        </ul>
        {total > neighbours.length && <p className="mt-2 text-xs text-muted">{t.landing.more(total - neighbours.length)}</p>}
      </>}
      <p className="mt-4 border-t border-line pt-4 text-xs leading-5 text-muted">{t.landing.sampleNote}</p>
    </aside>
  </div>
}

/** The marketing sections shown under the sign-in form: benchmark, wiki, search, indexing, audiences. */
export function Landing() {
  const { t } = useI18n()
  return <div className="landing">
    <section className="mx-auto w-full max-w-6xl px-6 pb-16 sm:px-10 lg:px-16" aria-label={t.landing.atWork}>
      <Reveal>
        <figure className="hero-shot overflow-hidden rounded-panel border border-line bg-surface shadow-[0_24px_60px_-32px_rgb(37_39_36/0.35)]">
          <img src="/images/application-preview.png" width={2555} height={1270} alt={t.landing.heroAlt} className="w-full" />
        </figure>
      </Reveal>
      <dl className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {highlights.map((item, index) => <Reveal key={item.value} delay={index * 90} className="border-t border-line pt-4">
          <dt className="font-display text-4xl tracking-tight text-accent tabular-nums"><CountUp value={item.value} prefix={item.prefix} suffix={item.suffix === 'call' ? t.landing.callSuffix : item.suffix} /></dt>
          <dd className="mt-2 text-sm font-medium">{t.landing.highlights[index].label}</dd>
          <dd className="mt-1 text-xs leading-5 text-muted">{t.landing.highlights[index].detail}</dd>
        </Reveal>)}
      </dl>
      <p className="mt-4 text-xs text-muted">{t.landing.measured}</p>
    </section>

    <section className="border-y border-line bg-surface" aria-labelledby="benchmark-title">
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-6 py-16 sm:px-10 lg:px-16">
        <Reveal className="max-w-3xl">
          <p className="eyebrow mb-3">{t.landing.benchmarkEyebrow}</p>
          <h2 id="benchmark-title" className="font-display text-3xl tracking-tight sm:text-4xl">{t.landing.benchmarkTitle}</h2>
          <p className="mt-4 text-sm leading-6 text-muted">{t.landing.benchmarkQuestion}</p>
          <p className="mt-4 text-sm leading-6 text-muted">{t.landing.benchmarkResultBefore}<strong className="font-semibold text-ink">{t.landing.benchmarkResultStrong}</strong>{t.landing.benchmarkResultAfter}</p>
          <p className="mt-4 text-xs leading-5 text-muted">{t.landing.benchmarkNote}</p>
        </Reveal>
        <Reveal delay={120}><BenchmarkComparison /></Reveal>
      </div>
    </section>

    <section className="mx-auto w-full max-w-6xl px-6 py-16 sm:px-10 lg:px-16" aria-labelledby="wiki-title">
      <div className="grid gap-10">
        <Reveal>
          <p className="eyebrow mb-3">{t.landing.wikiEyebrow}</p>
          <h2 id="wiki-title" className="font-display text-3xl tracking-tight sm:text-4xl">{t.landing.wikiTitle}</h2>
          <ul className="mt-5 space-y-3 text-sm leading-6">
            <li className="flex gap-2"><span aria-hidden className="mt-2 size-2 shrink-0 rounded-full bg-chart-terracotta" />{t.landing.wikiPoints[0]}</li>
            <li className="flex gap-2"><span aria-hidden className="mt-2 size-2 shrink-0 rounded-[2px] bg-chart-teal" />{t.landing.wikiPoints[1]}</li>
            <li className="flex gap-2"><span aria-hidden className="mt-2 size-2 shrink-0 rounded-full bg-chart-ochre" />{t.landing.wikiPoints[2]}</li>
            <li className="flex gap-2"><span aria-hidden className="mt-2 size-2 shrink-0 rounded-full bg-ink" />{t.landing.wikiPoints[3]}</li>
          </ul>
        </Reveal>
        <Reveal delay={120}><SampleWikiGraph /></Reveal>
      </div>
    </section>

    <section className="border-y border-line bg-surface" aria-labelledby="search-title">
      <div className="mx-auto w-full max-w-6xl px-6 py-16 sm:px-10 lg:px-16">
        <Reveal>
          <p className="eyebrow mb-3">{t.landing.searchEyebrow}</p>
          <h2 id="search-title" className="font-display text-3xl tracking-tight sm:text-4xl">{t.landing.searchTitle}</h2>
          <p className="mt-4 max-w-2xl text-sm leading-6 text-muted">{t.landing.searchText}</p>
        </Reveal>
        <ol className="search-ladder mt-10 grid gap-4 lg:grid-cols-5">
          {t.landing.ladder.map((step, index) => { const Icon = ladderIcons[index]; return <li key={step.title}>
            <Reveal delay={index * 110} className="h-full rounded-panel border border-line bg-canvas p-5">
              <Icon size={22} className="text-accent" aria-hidden />
              <h3 className="mt-3 font-semibold">{step.title}</h3>
              <p className="mt-2 text-sm leading-6 text-muted">{step.text}</p>
            </Reveal>
          </li> })}
        </ol>
        <div className="mt-8 grid gap-5 sm:grid-cols-2">
          <Reveal className="overflow-hidden rounded-panel border border-line bg-canvas">
            <img src="/images/preview-search.png" alt={t.landing.searchImageAlt} className="w-full object-contain p-4" loading="lazy" />
          </Reveal>
          <Reveal delay={120} className="overflow-hidden rounded-panel border border-line bg-surface">
            <img src="/images/preview-map.png" alt={t.landing.mapImageAlt} className="max-h-64 w-full object-contain p-4" loading="lazy" />
          </Reveal>
        </div>
      </div>
    </section>

    <section className="mx-auto w-full max-w-6xl px-6 py-16 sm:px-10 lg:px-16" aria-labelledby="indexing-title">
      <Reveal>
        <p className="eyebrow mb-3">{t.landing.indexingEyebrow}</p>
        <h2 id="indexing-title" className="font-display text-3xl tracking-tight sm:text-4xl">{t.landing.indexingTitle}</h2>
      </Reveal>
      <ol className="indexing-steps mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
        {t.landing.indexing.map((step, index) => { const Icon = indexingIcons[index]; return <li key={step.title}>
          <Reveal delay={index * 120}>
            <span className="flex size-11 items-center justify-center rounded-full border border-line bg-surface text-accent"><Icon size={22} aria-hidden /></span>
            <p className="mt-4 text-xs font-semibold tracking-widest text-accent">0{index + 1}</p>
            <h3 className="mt-1 text-lg font-semibold">{step.title}</h3>
            <p className="mt-2 text-sm leading-6 text-muted">{step.text}</p>
          </Reveal>
        </li> })}
      </ol>
      <Reveal delay={100} className="mt-10 grid items-center gap-6 rounded-panel border border-line bg-canvas p-5 sm:p-8 lg:grid-cols-2">
        <img src="/images/preview-indexing.png" alt={t.landing.indexingImageAlt} className="w-full object-contain" loading="lazy" />
        <div>
          <h3 className="text-lg font-semibold">{t.landing.followTitle}</h3>
          <p className="mt-2 text-sm leading-6 text-muted">{t.landing.followText}</p>
          <p className="mt-3 flex items-center gap-2 text-sm"><GitBranchIcon size={18} className="text-accent" aria-hidden />{t.landing.repositoriesText}</p>
        </div>
      </Reveal>
    </section>

    <section className="border-y border-line bg-surface" aria-labelledby="audience-title">
      <div className="mx-auto w-full max-w-6xl px-6 py-16 sm:px-10 lg:px-16">
        <Reveal>
          <p className="eyebrow mb-3">{t.landing.audienceEyebrow}</p>
          <h2 id="audience-title" className="font-display text-3xl tracking-tight sm:text-4xl">{t.landing.audienceTitle}</h2>
        </Reveal>
        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {t.landing.audiences.map((item, index) => <Reveal key={item.title} delay={index * 90} className="border-t border-line pt-4">
            <h3 className="font-semibold">{item.title}</h3>
            <p className="mt-2 text-sm leading-6 text-muted">{item.text}</p>
          </Reveal>)}
        </div>
        <Reveal delay={120} className="mt-10 flex flex-col gap-5 rounded-panel border border-line bg-canvas p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
          <div className="flex gap-4">
            <PlugsConnectedIcon size={28} className="shrink-0 text-accent" aria-hidden />
            <div>
              <h3 className="text-lg font-semibold">{t.landing.connectTitle}</h3>
              <p className="mt-1 text-sm leading-6 text-muted">{t.landing.connectText}</p>
            </div>
          </div>
          <a href={publicPageUrl('/connect')} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-control bg-accent px-5 text-sm font-medium text-white hover:bg-accent/90">{t.landing.getStarted}<span className="sr-only">{t.common.opensInNewTab}</span><ArrowRightIcon size={18} aria-hidden /></a>
        </Reveal>
      </div>
    </section>
  </div>
}
