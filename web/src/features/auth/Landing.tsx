import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  ArrowRightIcon, BookOpenTextIcon, DatabaseIcon, FileMagnifyingGlassIcon, GitBranchIcon, MagnifyingGlassIcon,
  PlugsConnectedIcon, QuotesIcon, ScissorsIcon, TreeStructureIcon, UploadSimpleIcon,
} from '@phosphor-icons/react'
import { publicPageUrl } from '../../api'
import { nodeStyleOf } from '../wiki/wikiGraphStyle'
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

const highlights = [
  { value: 35, prefix: '~', suffix: '%', label: 'less text for the AI to read', detail: 'than a word-for-word search, for the same complete answer' },
  { value: 0, prefix: '', suffix: '', label: 'irrelevant passages to sort', detail: 'where a word-for-word search returned 365' },
  { value: 1, prefix: '', suffix: ' call', label: 'from a business rule to its code', detail: 'with the exact file and line' },
  { value: 3, prefix: '~', suffix: '×', label: 'lighter storage', detail: 'thanks to a more compact index (estimate)' },
]

/** The facts a complete answer to the benchmark question holds, each checked against the source code. */
const facts = [
  'Gross receipts: rent × 12 × occupancy', 'Operating charges and their yearly growth', 'Depreciation by building component',
  'Notary fees: expense, capitalised or none', 'Loan payment formula and yearly schedule', '20-year projection with first-year proration',
  'Micro-BIC allowances and thresholds', 'Real regime: depreciation capped and carried forward', 'Tax: marginal rate + 18.6% social contributions',
]

const benchmark = [
  { name: 'Terrier Hub', how: 'Wiki first, then the right lines', tokens: 13_000, noise: 0, found: [1, 1, 1, 1, 1, 1, 1, 1, 1], ours: true },
  { name: 'Word-for-word search', how: 'Looks for the words in every file', tokens: 20_000, noise: 365, found: [1, 1, 1, 1, 1, 1, 1, 1, 1] },
  { name: 'Wiki alone', how: 'Summary pages only', tokens: 7_000, noise: 0, found: [0, 0, 0, 1, 0, 1, 0, 1, 0] },
  { name: 'Search by meaning', how: 'Similar passages only', tokens: 5_500, noise: 0, found: [0, 0, 0, 0, 0, 0, 0, 1, 0] },
].map(row => {
  const count = row.found.filter(Boolean).length
  return { ...row, count, perFact: Math.round(row.tokens / count) }
})

const thousands = (value: number) => `${(value / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })}k`

/**
 * Precision and cost side by side: facts found (higher is better) and tokens read (lower is better), on one scale up to
 * the most expensive approach.
 * The cheap approaches are cheap because they stop short: their missing facts and hatched bars say so.
 */
function BenchmarkComparison() {
  const [ref, inView] = useInView<HTMLDivElement>()
  // The bar scale is the most expensive approach: 20k tokens fills the bar.
  const maxTokens = Math.max(...benchmark.map(row => row.tokens))
  return <div ref={ref}>
    <div className="hidden grid-cols-[minmax(0,11rem)_1fr_1fr] gap-6 pb-3 text-xs text-muted sm:grid">
      <span />
      <span>Completeness: facts of the answer found <strong className="font-medium text-ink">· higher is better</strong></span>
      <span>Effort: text the AI reads, in tokens <strong className="font-medium text-ink">· lower is better</strong></span>
    </div>
    <ol className="divide-y divide-line border-y border-line" aria-label="Benchmark: facts found and tokens read, per approach">
      {benchmark.map((row, index) => {
        const complete = row.count === facts.length
        return <li key={row.name} className={`grid gap-3 py-4 sm:grid-cols-[minmax(0,11rem)_1fr_1fr] sm:items-center sm:gap-6 ${row.ours ? 'benchmark-ours' : ''}`}>
          <div>
            <p className={`font-semibold ${row.ours ? 'text-accent' : ''}`}>{row.name}</p>
            <p className="text-xs text-muted">{row.how}</p>
          </div>
          <div>
            <p className="mb-1 text-xs text-muted sm:hidden">Completeness · higher is better</p>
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
            {!complete && <p className="mt-1 text-xs text-danger">Incomplete: {facts.length - row.count} facts missing</p>}
          </div>
          <div>
            <p className="mb-1 text-xs text-muted sm:hidden">Effort · lower is better</p>
            <div className="flex items-center gap-3">
              <div className="h-3 flex-1 overflow-hidden rounded-full bg-subtle" aria-hidden="true">
                {/* An incomplete answer is hatched: it reads less only because it stops short. */}
                <div className={`benchmark-bar h-full rounded-full ${row.ours ? 'bg-accent' : complete ? 'bg-ink/45' : 'benchmark-bar-incomplete'}`}
                  style={{ width: inView ? `${row.tokens / maxTokens * 100}%` : '0%', transitionDelay: `${index * 120}ms` }} />
              </div>
              <span className={`w-12 text-right text-sm tabular-nums ${row.ours ? 'font-semibold' : ''}`}>{thousands(row.tokens)}</span>
            </div>
            <p className={`mt-1 text-xs tabular-nums ${complete ? 'text-muted' : 'text-danger'}`}>{complete
              ? `${thousands(row.perFact)} tokens per fact · ${row.noise ? `${row.noise} irrelevant passages` : 'nothing irrelevant'}`
              : 'Reads less only because it stops before the full answer'}</p>
          </div>
          <span className="sr-only">{row.name}: {row.count} of {facts.length} facts found{complete ? '' : ' (incomplete answer)'}, {row.tokens} tokens read, about {row.perFact} tokens per fact found, {row.noise} irrelevant passages.</span>
        </li>
      })}
    </ol>
    <details className="mt-4 text-sm">
      <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium underline decoration-line underline-offset-4">See the {facts.length} facts checked</summary>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[34rem] text-left text-xs">
          <thead><tr className="border-b border-line text-muted"><th className="py-2 pr-3 font-medium">Fact of the answer</th>{benchmark.map(row => <th key={row.name} className="px-2 py-2 text-center font-medium">{row.name}</th>)}</tr></thead>
          <tbody>{facts.map((fact, index) => <tr key={fact} className="border-b border-line/70">
            <td className="py-2 pr-3">{fact}</td>
            {benchmark.map(row => <td key={row.name} className={`px-2 py-2 text-center ${row.found.at(index) ? (row.ours ? 'font-semibold text-accent' : '') : 'text-muted'}`}>{row.found.at(index) ? '✓' : '–'}<span className="sr-only">{row.found.at(index) ? ' found' : ' missing'}</span></td>)}
          </tr>)}</tbody>
        </table>
      </div>
    </details>
  </div>
}

const indexing = [
  { icon: UploadSimpleIcon, title: 'Add your sources', text: 'Upload PDF, Markdown, text or CSV files (up to 10 MB), paste text, or link a code repository from GitHub or Azure DevOps.' },
  { icon: ScissorsIcon, title: 'Cut into short passages', text: 'Each document is cut into short passages that overlap slightly, so an answer can point to the exact paragraph, or to the exact line of code.' },
  { icon: DatabaseIcon, title: 'Index words and meaning', text: 'Every passage can be found by its exact words. Written documents can also be found by meaning, even when your question uses other words.' },
  { icon: TreeStructureIcon, title: 'Write the wiki', text: 'An AI reads each folder and writes linked summary pages for you, then updates only what changed. Every step shows the time left.' },
]

const ladder = [
  { icon: BookOpenTextIcon, title: 'Wiki', text: 'Start from the page that sums up the subject, then jump to the document or code it cites.' },
  { icon: FileMagnifyingGlassIcon, title: 'File outline', text: 'The table of contents of a file, with the line of each part, without reading it all.' },
  { icon: MagnifyingGlassIcon, title: 'Exact search', text: 'A name, an article number, an acronym: found word for word.' },
  { icon: QuotesIcon, title: 'Search by meaning', text: 'A question in your own words, matched against your written documents.' },
  { icon: ArrowRightIcon, title: 'Read before quoting', text: 'The few passages around the answer are read before anything is quoted.' },
]

const audiences = [
  { title: 'Developers', text: 'Understand part of the code without reading it all, and go straight to the right function.' },
  { title: 'Product owners', text: 'Write user stories that match what the product really does today.' },
  { title: 'Legal and business teams', text: 'Find an article by its number, or an idea by its meaning, with the exact quote.' },
  { title: 'AI assistants', text: 'Claude and Codex connect to your library and go straight to the right source.' },
]

// The graph library is large: it is only downloaded when the wiki section is reached, never for the sign-in form.
const WikiGraph = lazy(() => import('../wiki/WikiGraph').then(module => ({ default: module.WikiGraph })))

const linkPhrases: Record<string, [outgoing: string, incoming: string]> = {
  implements: ['Implements', 'Implemented by'], 'part-of': ['Part of', 'Contains'], 'depends-on': ['Depends on', 'Used by'],
  related: ['Related to', 'Related to'], mentions: ['Mentions', 'Mentioned by'],
}

/** A live, explorable graph of a real wiki: hover a page to see its links, select one to list them. */
function SampleWikiGraph() {
  const [ref, inView] = useInView<HTMLDivElement>()
  const [selected, setSelected] = useState('simulation-lmnp')
  const page = samplePage(selected)
  // Implementation links first: they are what joins the documentation to the code.
  const neighbours = sampleNeighbours(selected).toSorted((a, b) => Number(b.kind === 'implements') - Number(a.kind === 'implements')).slice(0, 8)
  const total = sampleNeighbours(selected).length
  // The graph draws on a canvas sized by a ResizeObserver; where those are missing, the picture of a real wiki stands in.
  const canDraw = typeof ResizeObserver !== 'undefined' && typeof IntersectionObserver !== 'undefined'
  return <div ref={ref} className="grid gap-5 lg:grid-cols-[3fr_1fr]">
    <div>
      {!canDraw && <img src="/images/preview-wiki.png" alt="Graph of an automatic wiki: documentation pages in warm colours linked to code modules in teal" className="w-full rounded-panel border border-line bg-surface object-contain p-4" loading="lazy" />}
      {canDraw && inView && <Suspense fallback={<p role="status" className="flex h-[28rem] items-center justify-center rounded-panel border border-line bg-surface text-sm text-muted">Loading the example wiki…</p>}>
        <WikiGraph sample={sampleWiki} version={null} center={null} onCenterChange={() => {}} onOpenPage={setSelected} />
      </Suspense>}
    </div>
    <aside aria-live="polite" className="h-fit rounded-panel border border-line bg-surface p-5">
      <p className="eyebrow">Real wiki · selected page</p>
      {page && <>
        <h3 className="mt-3 text-lg font-semibold break-words">{page.label}</h3>
        <p className="mt-1 text-xs text-muted">{nodeStyleOf(page.kind).label} · {total} links</p>
        <ul className="mt-3 space-y-2 text-sm">
          {neighbours.map(({ page: other, kind, outgoing }) => <li key={`${kind}-${other.id}`}>
            <span className="block text-xs text-muted">{linkPhrases[kind]?.[outgoing ? 0 : 1] ?? kind}</span>
            <button type="button" className="text-left font-medium break-words underline decoration-line underline-offset-4 hover:decoration-ink" onClick={() => setSelected(other.id)}>{other.label}</button>
            <span className="text-xs text-muted"> · {nodeStyleOf(other.kind).label}</span>
          </li>)}
        </ul>
        {total > neighbours.length && <p className="mt-2 text-xs text-muted">and {total - neighbours.length} more</p>}
      </>}
      <p className="mt-4 border-t border-line pt-4 text-xs leading-5 text-muted">99 pages and 282 links of the real wiki of Moubri Toolkit, a French rental-management product, around its LMNP simulation. Hover a page to bring out its links; select one to follow them.</p>
    </aside>
  </div>
}

/** The marketing sections shown under the sign-in form: benchmark, wiki, search, indexing, audiences. */
export function Landing() {
  return <div className="landing">
    <section className="mx-auto w-full max-w-6xl px-6 pb-16 sm:px-10 lg:px-16" aria-label="Terrier Hub at work">
      <Reveal>
        <figure className="hero-shot overflow-hidden rounded-panel border border-line bg-surface shadow-[0_24px_60px_-32px_rgb(37_39_36/0.35)]">
          <img src="/images/application-preview.png" width={2555} height={1270} alt="Terrier Hub explore view: search results for “construction” with word-for-word and by-meaning matches beside a map of passages coloured by document" className="w-full" />
        </figure>
      </Reveal>
      <dl className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {highlights.map((item, index) => <Reveal key={item.label} delay={index * 90} className="border-t border-line pt-4">
          <dt className="font-display text-4xl tracking-tight text-accent tabular-nums"><CountUp value={item.value} prefix={item.prefix} suffix={item.suffix} /></dt>
          <dd className="mt-2 text-sm font-medium">{item.label}</dd>
          <dd className="mt-1 text-xs leading-5 text-muted">{item.detail}</dd>
        </Reveal>)}
      </dl>
      <p className="mt-4 text-xs text-muted">Measured on a real question about the code of a real product; figures are estimates.</p>
    </section>

    <section className="border-y border-line bg-surface" aria-labelledby="benchmark-title">
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-6 py-16 sm:px-10 lg:px-16">
        <Reveal className="max-w-3xl">
          <p className="eyebrow mb-3">The benchmark</p>
          <h2 id="benchmark-title" className="font-display text-3xl tracking-tight sm:text-4xl">Every fact of the answer, for the least reading.</h2>
          <p className="mt-4 text-sm leading-6 text-muted">One question on a real repository of 309 files: “How does Moubri Toolkit compute its LMNP rental simulations?” A complete answer holds 9 facts, from the depreciation split to the 18.6% social contributions.</p>
          <p className="mt-4 text-sm leading-6 text-muted">Reading more is not answering better. Word-for-word search found all 9 facts, buried in 365 irrelevant passages; the wiki alone or search by meaning alone read less, but missed most of them. Terrier Hub found all 9, each with its file and line, for about <strong className="font-semibold text-ink">1.4k tokens per fact</strong>: 35% less than word-for-word search.</p>
          <p className="mt-4 text-xs leading-5 text-muted">Facts checked against the source code. Tokens measure how much text the AI reads; the counts are estimates.</p>
        </Reveal>
        <Reveal delay={120}><BenchmarkComparison /></Reveal>
      </div>
    </section>

    <section className="mx-auto w-full max-w-6xl px-6 py-16 sm:px-10 lg:px-16" aria-labelledby="wiki-title">
      <div className="grid gap-10">
        <Reveal>
          <p className="eyebrow mb-3">The automatic wiki</p>
          <h2 id="wiki-title" className="font-display text-3xl tracking-tight sm:text-4xl">The wiki shows where to look. The sources prove what is true.</h2>
          <ul className="mt-5 space-y-3 text-sm leading-6">
            <li className="flex gap-2"><span aria-hidden className="mt-2 size-2 shrink-0 rounded-full bg-chart-terracotta" />Pages on features, business rules, key ideas, code and APIs, written for you from your documents and code.</li>
            <li className="flex gap-2"><span aria-hidden className="mt-2 size-2 shrink-0 rounded-[2px] bg-chart-teal" />Every rule links to the code that applies it, and every statement points to the passage it comes from.</li>
            <li className="flex gap-2"><span aria-hidden className="mt-2 size-2 shrink-0 rounded-full bg-chart-ochre" />Key figures of the code (thresholds, rates, formulas) with their exact line.</li>
            <li className="flex gap-2"><span aria-hidden className="mt-2 size-2 shrink-0 rounded-full bg-ink" />A page is flagged out of date as soon as the code it describes changes.</li>
          </ul>
        </Reveal>
        <Reveal delay={120}><SampleWikiGraph /></Reveal>
      </div>
    </section>

    <section className="border-y border-line bg-surface" aria-labelledby="search-title">
      <div className="mx-auto w-full max-w-6xl px-6 py-16 sm:px-10 lg:px-16">
        <Reveal>
          <p className="eyebrow mb-3">Every search in its place</p>
          <h2 id="search-title" className="font-display text-3xl tracking-tight sm:text-4xl">From the big picture down to the exact line.</h2>
          <p className="mt-4 max-w-2xl text-sm leading-6 text-muted">Terrier Hub picks the right way to search for each question, and stops as soon as what it has read answers it.</p>
        </Reveal>
        <ol className="search-ladder mt-10 grid gap-4 lg:grid-cols-5">
          {ladder.map((step, index) => <li key={step.title}>
            <Reveal delay={index * 110} className="h-full rounded-panel border border-line bg-canvas p-5">
              <step.icon size={22} className="text-accent" aria-hidden />
              <h3 className="mt-3 font-semibold">{step.title}</h3>
              <p className="mt-2 text-sm leading-6 text-muted">{step.text}</p>
            </Reveal>
          </li>)}
        </ol>
        <div className="mt-8 grid gap-5 sm:grid-cols-2">
          <Reveal className="overflow-hidden rounded-panel border border-line bg-canvas">
            <img src="/images/preview-search.png" alt="Search results showing a word-for-word match and a match by meaning" className="w-full object-contain p-4" loading="lazy" />
          </Reveal>
          <Reveal delay={120} className="overflow-hidden rounded-panel border border-line bg-surface">
            <img src="/images/preview-map.png" alt="Map of document passages, coloured by document" className="max-h-64 w-full object-contain p-4" loading="lazy" />
          </Reveal>
        </div>
      </div>
    </section>

    <section className="mx-auto w-full max-w-6xl px-6 py-16 sm:px-10 lg:px-16" aria-labelledby="indexing-title">
      <Reveal>
        <p className="eyebrow mb-3">Adding documents</p>
        <h2 id="indexing-title" className="font-display text-3xl tracking-tight sm:text-4xl">From a file to an answer you can trust, in four steps.</h2>
      </Reveal>
      <ol className="indexing-steps mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
        {indexing.map((step, index) => <li key={step.title}>
          <Reveal delay={index * 120}>
            <span className="flex size-11 items-center justify-center rounded-full border border-line bg-surface text-accent"><step.icon size={22} aria-hidden /></span>
            <p className="mt-4 text-xs font-semibold tracking-widest text-accent">0{index + 1}</p>
            <h3 className="mt-1 text-lg font-semibold">{step.title}</h3>
            <p className="mt-2 text-sm leading-6 text-muted">{step.text}</p>
          </Reveal>
        </li>)}
      </ol>
      <Reveal delay={100} className="mt-10 grid items-center gap-6 rounded-panel border border-line bg-canvas p-5 sm:p-8 lg:grid-cols-2">
        <img src="/images/preview-indexing.png" alt="Document indexing progress with passages prepared and time remaining" className="w-full object-contain" loading="lazy" />
        <div>
          <h3 className="text-lg font-semibold">Follow every document as it is prepared</h3>
          <p className="mt-2 text-sm leading-6 text-muted">See how many passages are ready, the pace and the time left. If the indexing service asks to slow down, finished work is kept and the wait is shown.</p>
          <p className="mt-3 flex items-center gap-2 text-sm"><GitBranchIcon size={18} className="text-accent" aria-hidden />Repositories stay up to date: only the files that changed are fetched again.</p>
        </div>
      </Reveal>
    </section>

    <section className="border-y border-line bg-surface" aria-labelledby="audience-title">
      <div className="mx-auto w-full max-w-6xl px-6 py-16 sm:px-10 lg:px-16">
        <Reveal>
          <p className="eyebrow mb-3">Who it is for</p>
          <h2 id="audience-title" className="font-display text-3xl tracking-tight sm:text-4xl">One library, every way of asking.</h2>
        </Reveal>
        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {audiences.map((item, index) => <Reveal key={item.title} delay={index * 90} className="border-t border-line pt-4">
            <h3 className="font-semibold">{item.title}</h3>
            <p className="mt-2 text-sm leading-6 text-muted">{item.text}</p>
          </Reveal>)}
        </div>
        <Reveal delay={120} className="mt-10 flex flex-col gap-5 rounded-panel border border-line bg-canvas p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
          <div className="flex gap-4">
            <PlugsConnectedIcon size={28} className="shrink-0 text-accent" aria-hidden />
            <div>
              <h3 className="text-lg font-semibold">Connect your AI assistant</h3>
              <p className="mt-1 text-sm leading-6 text-muted">Claude and Codex sign in to your account and search your library. They only read, and only what you can read.</p>
            </div>
          </div>
          <a href={publicPageUrl('/connect')} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-control bg-accent px-5 text-sm font-medium text-white hover:bg-accent/90">Get started<span className="sr-only"> (opens in a new tab)</span><ArrowRightIcon size={18} aria-hidden /></a>
        </Reveal>
      </div>
    </section>
  </div>
}
