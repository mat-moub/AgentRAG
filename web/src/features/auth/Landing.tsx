import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import {
  ArrowRightIcon, BookOpenTextIcon, BriefcaseIcon, CodeIcon, FileMagnifyingGlassIcon, MagnifyingGlassIcon, PlugsConnectedIcon,
  QuotesIcon, RobotIcon, ScalesIcon,
} from '@phosphor-icons/react'
import { publicPageUrl } from '../../api'
import type { Passage } from '../../api'
import { formatNumber, useI18n } from '../../i18n'
import { PassageExcerpt, PassageMap, PassageResultList } from '../workspace/Explore'
import { documentColors } from '../workspace/passageMap'
import { FeatureComparison } from './FeatureComparison'
import { HeroStory } from './HeroStory'
import { HowItWorks } from './HowItWorks'
import { reducedMotion, useInView } from './motion'
import { samplePassages } from './samplePassages'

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

// Icons of the search ladder and of the audiences, in the order of their texts in the dictionaries.
const audienceIcons = [CodeIcon, BriefcaseIcon, ScalesIcon, RobotIcon]
const ladderIcons = [BookOpenTextIcon, FileMagnifyingGlassIcon, MagnifyingGlassIcon, QuotesIcon, ArrowRightIcon]

/**
 * The Explore results and passage map, on sample documents: a suggested search recomputes the scores, so the badges,
 * the opacity of the points and the exact-phrase rings change as they do in the application.
 */
function SampleExplore() {
  const { t } = useI18n()
  const sample = t.landing.sample
  // The search is kept as an index, so switching the language keeps the same search in the new language.
  const [searchIndex, setSearchIndex] = useState(-1)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const query = sample.suggestions[searchIndex] ?? ''
  const passages = useMemo(() => samplePassages(sample, query), [sample, query])
  const sorted = passages.toSorted((a, b) => (b.score ?? 0) - (a.score ?? 0))
  // Overlapping passages repeat a text: the list keeps the best of each, the map shows them all.
  const results = sorted.filter((passage, index) => sorted.findIndex(other => other.content === passage.content) === index).slice(0, 6)
  const selected = passages.find(passage => passage.id === selectedId) ?? results[0]
  const colorOf = (documentId: number) => documentColors[(documentId - 1) % documentColors.length]
  const score = (passage: Passage) => !query || passage.score == null
    ? t.explore.passage(passage.index + 1)
    : t.explore.similarity(formatNumber(passage.score, { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
  const search = (index: number) => { setSearchIndex(index); setSelectedId(null) }
  const chip = (pressed: boolean) => `inline-flex min-h-10 items-center gap-1.5 rounded-full border px-4 text-sm transition-colors ${pressed
    ? 'border-accent bg-accent/10 font-medium text-accent' : 'border-line bg-surface hover:border-muted/60'}`
  return <div className="grid gap-6 rounded-panel border border-line bg-canvas p-5 sm:p-7">
    <div>
      <h3 className="text-lg font-semibold">{sample.title}</h3>
      <div role="group" aria-label={sample.queries} className="mt-3 flex flex-wrap gap-2">
        <button type="button" aria-pressed={searchIndex < 0} className={chip(searchIndex < 0)} onClick={() => search(-1)}>{sample.all}</button>
        {sample.suggestions.map((suggestion, index) => <button key={suggestion} type="button" aria-pressed={searchIndex === index} className={chip(searchIndex === index)} onClick={() => search(index)}>
          <MagnifyingGlassIcon size={15} aria-hidden />{suggestion}
        </button>)}
      </div>
    </div>
    <div className="grid gap-8 lg:grid-cols-2">
      <div className="min-w-0">
        <h4 className="break-words font-display text-2xl">{query ? t.explore.resultsFor(query) : t.explore.indexedPassages}</h4>
        <p className="mt-2 text-xs text-muted">{t.explore.count(passages.length)}{query && t.explore.matches(passages.filter(passage => passage.exact).length)}</p>
        <PassageResultList passages={results} searched={query} selectedId={selected?.id ?? null} onSelect={setSelectedId} score={score} colorOf={colorOf} className="thin-scroll mt-4 max-h-[27rem] overflow-y-auto p-0.5" />
      </div>
      {/* As in Explore: the selected excerpt first, then a compact map whose legend opens from its Legend button. */}
      <div className="flex min-w-0 flex-col">
        {selected && <div aria-live="polite" className="flex-1">
          <h4 className="font-display text-2xl">{t.explore.excerptTitle}</h4>
          <div className="mt-3"><PassageExcerpt passage={selected} searched={query} color={colorOf(selected.documentId)} large
            label={!query || selected.score == null ? t.explore.passage(selected.index + 1) : `${t.explore.passage(selected.index + 1)} · ${score(selected)}`} /></div>
        </div>}
        <div className={selected ? 'mt-5 border-t border-line pt-4' : ''}>
          <h4 className="font-display text-lg">{t.explore.mapTitle}</h4>
          <div className="mt-2"><PassageMap passages={passages} searched={query} selectedId={selected?.id ?? null} onSelect={setSelectedId} colorOf={colorOf} score={score} className="h-40" compact /></div>
        </div>
      </div>
    </div>
    <p className="text-xs leading-5 text-muted">{sample.note}</p>
  </div>
}

/** One practical case of the example, for one audience: what they ask, and what they get back with its sources. */
function AudienceCase({ index }: { index: number }) {
  const { t } = useI18n()
  const item = t.landing.audiences[index]
  const Icon = audienceIcons[index]
  return <article className="flex h-full flex-col rounded-panel border border-line bg-canvas p-5 sm:p-6">
    <div className="flex items-center gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-accent"><Icon size={20} aria-hidden /></span>
      <h3 className="text-lg font-semibold">{item.title}</h3>
    </div>
    <p className="mt-3 text-sm leading-6 text-muted">{item.text}</p>
    <div className="mt-5 flex flex-1 flex-col gap-3 border-t border-line pt-5">
      <p className="self-end rounded-panel bg-subtle px-3.5 py-2 text-sm leading-6"><span className="sr-only">{t.landing.asks} </span>{item.question}</p>
      <p className="text-sm leading-6"><span className="sr-only">{t.landing.answers} </span>{item.answer}</p>
      <ul className="mt-auto flex flex-wrap gap-1.5 pt-1" aria-label={t.landing.sources}>
        {item.sources.map(source => <li key={source} className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-xs text-muted"><QuotesIcon size={12} className="text-accent" aria-hidden />{source}</li>)}
      </ul>
    </div>
  </article>
}

/**
 * The sections shown under the sign-in form, on one example from start to end: what AgentRAG does (the animated hero,
 * then search from the big picture to the exact line), how (four steps), for whom (practical cases) and why (what each
 * way of searching can do).
 */
export function Landing() {
  const { t } = useI18n()
  return <div className="landing">
    <section className="mx-auto w-full max-w-6xl px-6 pb-16 sm:px-10 lg:px-16" aria-label={t.landing.atWork}>
      <Reveal><HeroStory /></Reveal>
      <dl className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {highlights.map((item, index) => <Reveal key={item.value} delay={index * 90} className="border-t border-line pt-4">
          <dt className="font-display text-4xl tracking-tight text-accent tabular-nums"><CountUp value={item.value} prefix={item.prefix} suffix={item.suffix === 'call' ? t.landing.callSuffix : item.suffix} /></dt>
          <dd className="mt-2 text-sm font-medium">{t.landing.highlights[index].label}</dd>
          <dd className="mt-1 text-xs leading-5 text-muted">{t.landing.highlights[index].detail}</dd>
        </Reveal>)}
      </dl>
      <p className="mt-4 text-xs text-muted">{t.landing.measured}</p>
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
        <Reveal className="mt-8"><SampleExplore /></Reveal>
      </div>
    </section>

    <section className="mx-auto w-full max-w-6xl px-6 py-16 sm:px-10 lg:px-16" aria-labelledby="indexing-title">
      <Reveal>
        <p className="eyebrow mb-3">{t.landing.indexingEyebrow}</p>
        <h2 id="indexing-title" className="font-display text-3xl tracking-tight sm:text-4xl">{t.landing.indexingTitle}</h2>
        <p className="mt-4 max-w-2xl text-sm leading-6 text-muted">{t.landing.how.intro}</p>
      </Reveal>
      <Reveal delay={100} className="mt-10"><HowItWorks /></Reveal>
    </section>

    <section className="border-y border-line bg-surface" aria-labelledby="audience-title">
      <div className="mx-auto w-full max-w-6xl px-6 py-16 sm:px-10 lg:px-16">
        <Reveal>
          <p className="eyebrow mb-3">{t.landing.audienceEyebrow}</p>
          <h2 id="audience-title" className="font-display text-3xl tracking-tight sm:text-4xl">{t.landing.audienceTitle}</h2>
          <p className="mt-4 max-w-2xl text-sm leading-6 text-muted">{t.landing.audienceText}</p>
        </Reveal>
        <ul className="mt-8 grid gap-5 md:grid-cols-2">
          {t.landing.audiences.map((item, index) => <li key={item.title}><Reveal delay={index * 90} className="h-full"><AudienceCase index={index} /></Reveal></li>)}
        </ul>
      </div>
    </section>

    <section className="mx-auto w-full max-w-6xl px-6 py-16 sm:px-10 lg:px-16" aria-labelledby="why-title">
      <Reveal className="max-w-3xl">
        <p className="eyebrow mb-3">{t.landing.why.eyebrow}</p>
        <h2 id="why-title" className="font-display text-3xl tracking-tight sm:text-4xl">{t.landing.why.title}</h2>
        <p className="mt-4 text-sm leading-6 text-muted">{t.landing.why.text}</p>
      </Reveal>
      <Reveal delay={100} className="mt-8"><FeatureComparison /></Reveal>
      <Reveal delay={120} className="mt-10 flex flex-col gap-5 rounded-panel border border-line bg-surface p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
        <div className="flex gap-4">
          <PlugsConnectedIcon size={28} className="shrink-0 text-accent" aria-hidden />
          <div>
            <h3 className="text-lg font-semibold">{t.landing.connectTitle}</h3>
            <p className="mt-1 text-sm leading-6 text-muted">{t.landing.connectText}</p>
          </div>
        </div>
        <a href={publicPageUrl('/connect')} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-control bg-accent px-5 text-sm font-medium text-white hover:bg-accent/90">{t.landing.getStarted}<span className="sr-only">{t.common.opensInNewTab}</span><ArrowRightIcon size={18} aria-hidden /></a>
      </Reveal>
    </section>
  </div>
}
