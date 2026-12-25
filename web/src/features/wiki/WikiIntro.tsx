import { useState } from 'react'
import type { ReactNode } from 'react'
import {
  ArrowDownIcon, ArrowRightIcon, ArrowsClockwiseIcon, BookOpenTextIcon, BrainIcon, CheckCircleIcon, ClockIcon, CodeIcon,
  FileTextIcon, GitBranchIcon, GraphIcon, MagnifyingGlassIcon, PlugsConnectedIcon, XCircleIcon, TimerIcon } from '@phosphor-icons/react'
import { Button, Field, Notice } from '../../components/ui'
import { Mascot } from '../../components/Mascot'
import type * as api from '../../api'
import { useI18n } from '../../i18n'

type Shape = 'feature' | 'rule' | 'concept' | 'module' | 'api' | 'data-entity'

/** The same shapes and colours as the wiki graph legend: warm and round for documentation, cool and angular for code. */
function KindMark({ shape }: { shape: Shape }) {
  const warm = 'var(--color-chart-terracotta)'
  const cool = 'var(--color-chart-teal)'
  const marks: Record<Shape, ReactNode> = {
    feature: <circle cx="8" cy="8" r="6" fill={warm} />,
    rule: <circle cx="8" cy="8" r="5" fill="none" stroke={warm} strokeWidth="2.5" />,
    concept: <circle cx="8" cy="8" r="4.5" fill="var(--color-chart-ochre)" />,
    module: <rect x="2" y="2" width="12" height="12" rx="3" fill={cool} />,
    api: <polygon points="8,1.5 13.6,4.75 13.6,11.25 8,14.5 2.4,11.25 2.4,4.75" fill="var(--color-chart-deep-teal)" />,
    'data-entity': <rect x="3" y="3" width="10" height="10" fill="none" stroke={cool} strokeWidth="2.5" />,
  }
  return <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden className="shrink-0">{marks[shape]}</svg>
}

function Section({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return <section className="space-y-4">
    <div><h3 className="text-lg font-semibold tracking-tight">{title}</h3>{intro && <p className="mt-1 text-sm leading-6 text-muted">{intro}</p>}</div>
    {children}
  </section>
}

/** A diagram: the content carries the meaning as text; the caption says what to read in it. */
function Figure({ label, caption, children }: { label: string; caption: string; children: ReactNode }) {
  return <figure aria-label={label} className="rounded-panel border border-line bg-surface p-4 sm:p-6">
    {children}
    <figcaption className="mt-4 text-xs leading-5 text-muted">{caption}</figcaption>
  </figure>
}

// Icons, shapes and figures only: the texts are in the dictionaries, in the same order.
const stageIcons = [<FileTextIcon key="sources" size={22} aria-hidden />, <BrainIcon key="read" size={22} aria-hidden />, <BookOpenTextIcon key="write" size={22} aria-hidden />, <GraphIcon key="link" size={22} aria-hidden />]

function BuildDiagram() {
  const { t } = useI18n()
  const stages = t.wikiIntro.stages.map((stage, index) => ({ ...stage, icon: stageIcons[index] }))
  return <Figure label={t.wikiIntro.buildLabel} caption={t.wikiIntro.buildCaption}>
    <ol className="flex flex-col items-stretch gap-2 lg:flex-row lg:items-center">
      {stages.map((stage, index) => <li key={stage.title} className="flex flex-col items-center gap-2 lg:flex-1 lg:flex-row">
        <div className="w-full rounded-control border border-line bg-canvas p-4 lg:min-h-44">
          <div className="flex items-center gap-2 text-primary">{stage.icon}<span className="text-xs font-semibold tracking-wide uppercase">{t.wikiIntro.step(index + 1)}</span></div>
          <p className="mt-2 font-semibold">{stage.title}</p>
          <p className="mt-1 text-sm leading-6 text-muted">{stage.text}</p>
        </div>
        {index < stages.length - 1 && <><ArrowDownIcon size={20} aria-hidden className="shrink-0 text-muted lg:hidden" /><ArrowRightIcon size={20} aria-hidden className="hidden shrink-0 text-muted lg:block" /></>}
      </li>)}
    </ol>
  </Figure>
}

const traceShapes: { doc: Shape; code: Shape }[] = [{ doc: 'feature', code: 'module' }, { doc: 'rule', code: 'api' }, { doc: 'concept', code: 'data-entity' }]

function TraceDiagram() {
  const { t } = useI18n()
  const traces = t.wikiIntro.traces.map((trace, index) => ({
    doc: [traceShapes[index].doc, ...trace.doc] as [Shape, string, string],
    code: [traceShapes[index].code, ...trace.code] as [Shape, string, string],
  }))
  const card = ([shape, kind, title]: [Shape, string, string]) => <div className="min-w-0 rounded-control border border-line bg-canvas p-3">
    <p className="flex items-center gap-2 text-xs text-muted"><KindMark shape={shape} />{kind}</p>
    <p className="mt-1 text-sm font-semibold break-words">{title}</p>
  </div>
  return <Figure label={t.wikiIntro.traceLabel} caption={t.wikiIntro.traceCaption}>
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-x-2 gap-y-3 sm:gap-x-4">
      <p className="text-xs font-semibold tracking-wide text-muted uppercase">{t.wikiIntro.whatProduct}</p><span />
      <p className="text-xs font-semibold tracking-wide text-muted uppercase">{t.wikiIntro.howCode}</p>
      {traces.map(trace => <div key={trace.doc[2]} className="contents">
        {card(trace.doc)}
        <div className="flex flex-col items-center text-ink"><span className="text-[11px] text-muted">{t.wikiIntro.implements}</span><svg width="44" height="12" viewBox="0 0 44 12" aria-hidden><path d="M42 6H4M10 1 4 6l6 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg></div>
        {card(trace.code)}
      </div>)}
    </div>
  </Figure>
}

function DecisionDiagram() {
  const { t } = useI18n()
  const question = (text: string) => <div className="rounded-control border border-line bg-canvas p-3 text-sm font-semibold leading-6">{text}</div>
  const answer = (yes: boolean, text: string) => <p className={`flex items-start gap-2 text-sm leading-6 ${yes ? 'text-ink' : 'text-muted'}`}>
    {yes ? <CheckCircleIcon size={20} aria-hidden className="mt-0.5 shrink-0 text-primary" /> : <XCircleIcon size={20} aria-hidden className="mt-0.5 shrink-0" />}<span><span className="font-semibold">{yes ? t.wikiIntro.yes : t.wikiIntro.no}</span> — {text}</span>
  </p>
  return <Figure label={t.wikiIntro.decisionLabel} caption={t.wikiIntro.decisionCaption}>
    <div className="space-y-3">
      {question(t.wikiIntro.question1)}
      <div className="space-y-1 border-l-2 border-line pl-4">{answer(false, t.wikiIntro.answer1No)}{answer(true, t.wikiIntro.answer1Yes)}</div>
      {question(t.wikiIntro.question2)}
      <div className="space-y-1 border-l-2 border-line pl-4">{answer(false, t.wikiIntro.answer2No)}{answer(true, t.wikiIntro.answer2Yes)}</div>
    </div>
  </Figure>
}

const exampleIcons = [CodeIcon, PlugsConnectedIcon, FileTextIcon, BookOpenTextIcon, GitBranchIcon, MagnifyingGlassIcon]
const stepIcons = [FileTextIcon, BookOpenTextIcon, ClockIcon, ArrowsClockwiseIcon]

/**
 * Shown while a folder has no wiki, or has one that was never built: explains what an LLM wiki is, when it is worth
 * creating, and offers to create or build it.
 */
export function WikiIntro({ folder, wiki, busy, error, onCreate, onBuild }: {
  folder: api.Folder; wiki: api.Wiki | null; busy: boolean; error: string
  onCreate: (language: string) => void; onBuild: () => void
}) {
  const { t } = useI18n()
  const [language, setLanguage] = useState('')
  const examples = t.wikiIntro.examples.map((example, index) => { const Icon = exampleIcons[index]; return { ...example, icon: <Icon size={20} aria-hidden /> } })
  const steps = t.wikiIntro.steps.map((step, index) => { const Icon = stepIcons[index]; return { ...step, icon: <Icon size={20} aria-hidden /> } })
  const canAct = wiki ? wiki.canRefresh : folder.canWrite
  const action = !canAct
    ? <p className="text-sm leading-6 text-muted">{wiki ? t.wikiIntro.notBuilt : t.wikiIntro.noWiki} {wiki ? t.wikiIntro.canBuild : t.wikiIntro.canCreate}</p>
    : wiki
      ? <Button busy={busy} onClick={onBuild}><ArrowsClockwiseIcon size={18} aria-hidden />{t.wikiIntro.build}</Button>
      : <form className="space-y-4" onSubmit={event => { event.preventDefault(); onCreate(language) }}>
        <Field label={t.wikiIntro.language} hint={t.wikiIntro.languageHint} maxLength={50} value={language} onChange={event => setLanguage(event.target.value)} disabled={busy} />
        <Button type="submit" busy={busy}><BookOpenTextIcon size={18} aria-hidden />{t.wikiIntro.createAndBuild}</Button>
      </form>

  return <div className="min-h-0 flex-1 animate-enter overflow-y-auto">
    <div className="mx-auto w-full max-w-5xl space-y-12 px-5 py-6 sm:px-10 sm:py-10">
      <header className="grid gap-8 lg:grid-cols-[1fr_22rem] lg:items-start">
        <div className="space-y-4">
          <p className="text-xs font-semibold tracking-wide text-primary uppercase">{t.wikiIntro.eyebrow}</p>
          <h2 className="font-display text-3xl leading-tight sm:text-4xl">{t.wikiIntro.title(folder.name)}</h2>
          <p className="text-base leading-7 text-muted">{t.wikiIntro.text}</p>
          <ul className="space-y-2 text-sm leading-6">
            <li className="flex gap-2"><CheckCircleIcon size={20} aria-hidden className="mt-0.5 shrink-0 text-primary" />{t.wikiIntro.benefits[0]}</li>
            <li className="flex gap-2"><CheckCircleIcon size={20} aria-hidden className="mt-0.5 shrink-0 text-primary" />{t.wikiIntro.benefits[1]}</li>
            <li className="flex gap-2"><CheckCircleIcon size={20} aria-hidden className="mt-0.5 shrink-0 text-primary" />{t.wikiIntro.benefits[2]}</li>
          </ul>
        </div>
        <div>
          <Mascot scene="read" className="relative z-10 mx-auto -mb-3 w-36 sm:w-40" />
          <div className="space-y-4 rounded-panel border border-line bg-surface p-5">
            <p className="font-semibold">{wiki ? t.wikiIntro.readyTitle : t.wikiIntro.createTitle}</p>
            {wiki && canAct && <p className="text-sm leading-6 text-muted">{t.wikiIntro.readyText}</p>}
            {error && <Notice>{error}</Notice>}
            {action}
            {canAct && <p className="flex gap-2 text-sm leading-6 text-muted"><TimerIcon size={18} aria-hidden className="mt-0.5 shrink-0" />{t.wikiIntro.benchmarkAfter}</p>}
          </div>
        </div>
      </header>

      <Section title={t.wikiIntro.howItWorks} intro={t.wikiIntro.howItWorksIntro}>
        <BuildDiagram />
        <TraceDiagram />
      </Section>

      <Section title={t.wikiIntro.howToCreate}>
        <ol className="grid gap-3 sm:grid-cols-2">
          {steps.map((step, index) => <li key={step.title} className="flex gap-3 rounded-panel border border-line p-4">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-subtle text-sm font-semibold tabular-nums">{index + 1}</span>
            <div><p className="flex items-center gap-2 font-semibold"><span className="text-primary">{step.icon}</span>{step.title}</p><p className="mt-1 text-sm leading-6 text-muted">{step.text}</p></div>
          </li>)}
        </ol>
      </Section>

      <Section title={t.wikiIntro.rightTitle} intro={t.wikiIntro.rightIntro}>
        <DecisionDiagram />
      </Section>

      <Section title={t.wikiIntro.benefitTitle}>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {examples.map(example => <li key={example.title} className="rounded-panel border border-line p-4">
            <p className="flex items-center gap-2 font-semibold"><span className="text-primary">{example.icon}</span>{example.title}</p>
            <p className="mt-1 text-sm leading-6 text-muted">{example.text}</p>
          </li>)}
        </ul>
      </Section>

      <Section title={t.wikiIntro.notWorthTitle} intro={t.wikiIntro.notWorthIntro}>
        <ul className="divide-y divide-line border-y border-line">
          {t.wikiIntro.notWorthIt.map(([title, text]) => <li key={title} className="flex gap-3 py-3 text-sm leading-6">
            <XCircleIcon size={20} aria-hidden className="mt-0.5 shrink-0 text-muted" /><p><span className="font-semibold">{title}</span>: {text}</p>
          </li>)}
        </ul>
      </Section>
    </div>
  </div>
}
