import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import {
  ArrowRightIcon, BookOpenTextIcon, BriefcaseIcon, CodeIcon, FileCodeIcon, FileMagnifyingGlassIcon, FileTextIcon, GraphIcon, MagnifyingGlassIcon,
  HeadsetIcon, QuotesIcon, ScalesIcon,
} from '@phosphor-icons/react'
import { mcpServerUrl, publicPageUrl } from '../../api'
import { CopyField } from '../../components/CopyField'
import { Mascot } from '../../components/Mascot'
import { useI18n } from '../../i18n'
import { FeatureComparison } from './FeatureComparison'
import { HeroStory } from './HeroStory'
import { HowItWorks } from './HowItWorks'
import { canAnimate, reducedMotion, useInView, useVisible } from './motion'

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
const audienceIcons = [BriefcaseIcon, CodeIcon, HeadsetIcon, ScalesIcon]
const ladderIcons = [BookOpenTextIcon, FileMagnifyingGlassIcon, MagnifyingGlassIcon, QuotesIcon, ArrowRightIcon]

/**
 * The colour of each audience, from the palette the product already speaks in: teal like code passages and the code
 * pages of the wiki, terracotta like its features, ochre like its rules and ideas, blue for support. Whole
 * class names, so that Tailwind finds them. `solid` is dark enough to carry white text; `text` to be small text itself.
 * Same order as the audiences: product owners, developers, support, legal and business teams. Purple stays the AI
 * assistants' own, in the block that connects them.
 */
const audienceTones = [
  { solid: 'bg-primary', text: 'text-primary', tint: 'bg-chart-terracotta/7', line: 'border-chart-terracotta/35' },
  { solid: 'bg-chart-deep-teal', text: 'text-chart-deep-teal', tint: 'bg-chart-teal/7', line: 'border-chart-teal/35' },
  { solid: 'bg-chart-blue', text: 'text-chart-blue', tint: 'bg-chart-blue/7', line: 'border-chart-blue/35' },
  { solid: 'bg-tertiary', text: 'text-tertiary', tint: 'bg-chart-ochre/9', line: 'border-chart-ochre/40' },
]

/**
 * The look of a cited source, by what it is, in the colours of the wiki: code in teal, a wiki page in ochre, a passage
 * of a document in the accent of passage citations. Told from the name: a wiki page starts with "Wiki", a file of code
 * ends with its extension, maybe followed by a line.
 */
const sourceKinds = {
  code: { Icon: FileCodeIcon, className: 'border-chart-teal/40 bg-chart-teal/8', icon: 'text-chart-deep-teal' },
  wiki: { Icon: GraphIcon, className: 'border-chart-ochre/45 bg-chart-ochre/10', icon: 'text-tertiary' },
  doc: { Icon: FileTextIcon, className: 'border-accent/30 bg-accent/7', icon: 'text-accent' },
}
const sourceKind = (source: string) => /^wiki\b/i.test(source) ? sourceKinds.wiki : /\.[a-z]{1,5}(:\d+)?$/i.test(source) ? sourceKinds.code : sourceKinds.doc

/** How long each reader stays in front while the showcase goes through them by itself, as in the CSS animation. */
const audienceDwell = 8000

/**
 * The audiences, one at a time: a tab per reader in their colour (a row of tiles on a phone, a column on a wide
 * screen), and beside it their case played as a short conversation: their question, then the answer and its sources,
 * coloured by kind. While on screen it goes through the readers by itself, a bar filling under the reader in front;
 * it waits while hovered or off screen, and stops for good once the visitor picks a reader. Without animation
 * (reduced motion, no observer) it never moves by itself.
 */
function AudienceShowcase() {
  const { t } = useI18n()
  const audiences = t.landing.audiences
  const id = useId()
  const [active, setActive] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [ref, visible] = useVisible<HTMLDivElement>()
  const tabs = useRef<(HTMLButtonElement | null)[]>([])
  const animated = canAnimate()
  const item = audiences[active]
  const Icon = audienceIcons[active]
  const tone = audienceTones[active]

  const pick = (index: number, focus = false) => {
    setActive(index)
    setPlaying(false)
    if (focus) tabs.current[index]?.focus()
  }
  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = audiences.length - 1
    const targets: Record<string, number> = { ArrowRight: index + 1, ArrowDown: index + 1, ArrowLeft: index - 1, ArrowUp: index - 1, Home: 0, End: last }
    const target = targets[event.key]
    if (target === undefined) return
    event.preventDefault()
    pick((target + audiences.length) % audiences.length, true)
  }

  return <div ref={ref} className="audience-showcase mt-10 grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)] lg:gap-8">
    <div role="tablist" aria-label={t.landing.audiencePicker} className="grid grid-cols-4 gap-1.5 sm:gap-2 lg:grid-cols-1 lg:content-start">
      {audiences.map((reader, index) => {
        const ReaderIcon = audienceIcons[index]
        const readerTone = audienceTones[index]
        const on = index === active
        return <button key={reader.title} ref={element => { tabs.current[index] = element }} type="button" role="tab" id={`${id}-tab-${index}`}
          aria-selected={on} aria-controls={`${id}-panel`} aria-label={reader.title} tabIndex={on ? 0 : -1}
          onClick={() => pick(index)} onKeyDown={event => move(event, index)}
          className={`relative flex min-h-11 flex-col items-center gap-1.5 overflow-hidden rounded-panel border px-1 py-2.5 text-center transition-colors duration-300 lg:flex-row lg:items-start lg:gap-3 lg:px-4 lg:py-3.5 lg:text-left ${on
            ? `${readerTone.line} ${readerTone.tint} shadow-sm` : 'border-transparent hover:bg-subtle'}`}>
          <span className={`flex size-10 shrink-0 items-center justify-center rounded-full border transition-colors duration-300 ${on
            ? `border-transparent text-white shadow-sm ${readerTone.solid}` : `border-line bg-surface ${readerTone.text}`}`}>
            <ReaderIcon size={20} weight={on ? 'fill' : 'regular'} aria-hidden />
          </span>
          <span aria-hidden className={`text-[11px] leading-tight font-medium sm:text-xs lg:hidden ${on ? 'text-ink' : 'text-muted'}`}>{reader.short}</span>
          <span aria-hidden className="hidden min-w-0 lg:block">
            <span className={`block pt-2 text-sm font-semibold ${on ? 'text-ink' : 'text-muted'}`}>{reader.title}</span>
            {/* The reader's line unfolds under the one in front. */}
            <span className={`grid transition-[grid-template-rows,opacity] duration-300 ${on ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
              <span className="overflow-hidden text-xs leading-5 text-muted"><span className="block pt-1">{reader.text}</span></span>
            </span>
          </span>
          {on && animated && playing && <span key={active} aria-hidden onAnimationEnd={() => setActive(current => (current + 1) % audiences.length)}
            className={`audience-progress absolute inset-x-0 bottom-0 h-0.5 origin-left ${readerTone.solid} ${visible ? '' : 'paused'}`}
            style={{ animationDuration: `${audienceDwell}ms` }} />}
        </button>
      })}
    </div>

    <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${active}`}
      className={`relative isolate flex min-h-[25rem] flex-col overflow-hidden rounded-panel border p-4 transition-colors duration-500 sm:p-8 ${tone.line} ${tone.tint}`}>
      <span aria-hidden className={`absolute inset-x-0 top-0 h-1 transition-colors duration-500 ${tone.solid}`} />
      {/* The opacity on a wrapper: the entrance animation ends at full opacity. */}
      <span aria-hidden className="pointer-events-none absolute -right-12 -bottom-14 -z-10 opacity-[0.12]">
        <Icon key={`mark-${active}`} size={280} weight="thin" className={`rise-in ${tone.text}`} />
      </span>
      <div className="flex items-start gap-4">
        <span className={`hidden size-12 shrink-0 items-center justify-center rounded-full text-white shadow-sm transition-colors duration-500 sm:flex ${tone.solid}`}><Icon size={24} aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-xl tracking-tight sm:text-2xl">{item.title}</h3>
          <p className="mt-1 text-sm leading-6 text-muted">{item.text}</p>
        </div>
      </div>

      {/* Replayed for each reader. */}
      <Conversation key={active} item={item} solid={tone.solid} className="mt-5 sm:mt-7" />
    </div>
  </div>
}

/**
 * A question and the answer Terrier Hub gives, as a short conversation: the question in the asker's colour (`solid`),
 * then the answer and its sources, coloured by kind, one after the other.
 */
function Conversation({ item, solid, className = '' }: { item: { question: string; answer: string; sources: readonly string[] }; solid: string; className?: string }) {
  const { t } = useI18n()
  return <div className={`flex flex-1 flex-col gap-4 ${className}`}>
    <p className={`rise-in max-w-[92%] self-end rounded-panel rounded-br-sm px-4 py-2.5 text-[15px] leading-6 text-white shadow-sm sm:max-w-[85%] ${solid}`}>
      <span className="sr-only">{t.landing.asks} </span>{item.question}
    </p>
    <div className="rise-in flex items-start gap-3" style={{ animationDelay: '350ms' }}>
      <img src={`${import.meta.env.BASE_URL}brand/mark.png`} alt="" width="36" height="36" className="mt-0.5 hidden size-9 shrink-0 object-contain sm:block" />
      <div className="min-w-0 flex-1 rounded-panel rounded-tl-sm border border-line bg-surface p-4 shadow-sm">
        <p className="text-[15px] leading-7"><span className="sr-only">{t.landing.answers} </span>{item.answer}</p>
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label={t.landing.sources}>
          {item.sources.map((source, index) => {
            const kind = sourceKind(source)
            return <li key={source} className={`rise-in inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs text-ink ${kind.className}`}
              style={{ animationDelay: `${650 + index * 140}ms` }}>
              <kind.Icon size={13} className={kind.icon} aria-hidden />{source}
            </li>
          })}
        </ul>
      </div>
    </div>
  </div>
}

/**
 * Connecting an AI assistant: what it does, then the MCP address to paste into it and the guide that shows how.
 */
function ConnectAssistant() {
  const { t } = useI18n()
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-6 rounded-panel border border-line bg-surface p-5 sm:p-8 lg:grid-cols-2 lg:items-center lg:gap-10">
    <div className="flex gap-4">
      <Mascot scene="connect" className="w-20 shrink-0 self-center max-sm:hidden" />
      <div>
        {/* The assistants it connects to, as two overlapping badges; the text names them. */}
        <span aria-hidden className="mb-3 flex -space-x-2.5">
          {['claude', 'openai'].map(logo => <span key={logo} className="flex size-11 items-center justify-center rounded-full border border-line bg-surface shadow-sm">
            <img src={`${import.meta.env.BASE_URL}logos/${logo}.svg`} alt="" width="22" height="22" className="size-[22px]" />
          </span>)}
        </span>
        <h3 className="text-lg font-semibold">{t.landing.connectTitle}</h3>
        <p className="mt-1 text-sm leading-6 text-muted">{t.landing.connectText}</p>
      </div>
    </div>
    <div className="flex flex-col gap-4">
      <CopyField label={t.landing.mcpAddress} value={mcpServerUrl()} hint={t.landing.mcpHint} />
      <a href={publicPageUrl('/connect')} target="_blank" rel="noopener noreferrer"
        className="inline-flex min-h-11 items-center justify-center gap-2 self-start rounded-control bg-accent px-5 text-sm font-medium text-white hover:bg-accent/90">
        {t.landing.getStarted}<span className="sr-only">{t.common.opensInNewTab}</span><ArrowRightIcon size={18} aria-hidden />
      </a>
    </div>
  </div>
}

/**
 * The sections shown under the sign-in form, on one example from start to end: what Terrier Hub does (the animated hero,
 * then search from the big picture to the exact line), how (four steps), for whom (practical cases) and why (what each
 * way of searching can do).
 */
export function Landing() {
  const { t } = useI18n()
  return <div className="landing">
    <section className="mx-auto w-full max-w-6xl px-6 pb-16 sm:px-10 lg:px-16" aria-labelledby="at-work-title">
      <Reveal className="mb-8 max-w-2xl">
        <p className="eyebrow mb-3">{t.landing.atWork}</p>
        <h2 id="at-work-title" className="font-display text-3xl tracking-tight sm:text-4xl">{t.landing.atWorkTitle}</h2>
      </Reveal>
      <Reveal><HeroStory /></Reveal>
      <dl className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-6 sm:grid-cols-2 lg:grid-cols-4">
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
        <ol className="search-ladder mt-10 grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-5">
          {t.landing.ladder.map((step, index) => { const Icon = ladderIcons[index]; return <li key={step.title}>
            <Reveal delay={index * 110} className="h-full rounded-panel border border-line bg-canvas p-5">
              <Icon size={22} className="text-accent" aria-hidden />
              <h3 className="mt-3 font-semibold">{step.title}</h3>
              <p className="mt-2 text-sm leading-6 text-muted">{step.text}</p>
            </Reveal>
          </li> })}
        </ol>
      </div>
    </section>

    <section className="mx-auto w-full max-w-6xl px-6 py-16 sm:px-10 lg:px-16" aria-labelledby="audience-title">
      <Reveal>
        <p className="eyebrow mb-3">{t.landing.audienceEyebrow}</p>
        <h2 id="audience-title" className="font-display text-3xl tracking-tight sm:text-4xl">{t.landing.audienceTitle}</h2>
        <p className="mt-4 max-w-2xl text-sm leading-6 text-muted">{t.landing.audienceText}</p>
      </Reveal>
      <Reveal delay={90}><AudienceShowcase /></Reveal>
    </section>

    <section className="border-y border-line bg-surface" aria-labelledby="indexing-title">
      <div className="mx-auto w-full max-w-6xl px-6 py-16 sm:px-10 lg:px-16">
        <Reveal>
          <p className="eyebrow mb-3">{t.landing.indexingEyebrow}</p>
          <h2 id="indexing-title" className="font-display text-3xl tracking-tight sm:text-4xl">{t.landing.indexingTitle}</h2>
          <p className="mt-4 max-w-2xl text-sm leading-6 text-muted">{t.landing.how.intro}</p>
        </Reveal>
        <Reveal delay={100} className="mt-10"><HowItWorks /></Reveal>
      </div>
    </section>

    <section className="mx-auto w-full max-w-6xl px-6 py-16 sm:px-10 lg:px-16" aria-labelledby="why-title">
      <Reveal className="max-w-3xl">
        <p className="eyebrow mb-3">{t.landing.why.eyebrow}</p>
        <h2 id="why-title" className="font-display text-3xl tracking-tight sm:text-4xl">{t.landing.why.title}</h2>
        <p className="mt-4 text-sm leading-6 text-muted">{t.landing.why.text}</p>
      </Reveal>
      <Reveal delay={100} className="mt-8"><FeatureComparison /></Reveal>
      <Reveal delay={120} className="mt-10"><ConnectAssistant /></Reveal>
    </section>
  </div>
}
