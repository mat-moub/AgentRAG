import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import {
  CheckCircleIcon, DatabaseIcon, FileMdIcon, FilePdfIcon, GitBranchIcon, PauseIcon, PlayIcon, ScissorsIcon, TreeStructureIcon,
  UploadSimpleIcon,
} from '@phosphor-icons/react'
import type { Passage } from '../../api'
import { CodePassageCard, PassageCard, SourceHeader } from '../../components/PassageCard'
import { IconButton } from '../../components/ui'
import { useI18n } from '../../i18n'
import { PassageMap } from '../workspace/Explore'
import { documentColors } from '../workspace/passageMap'
import { canAnimate, useMediaQuery, useVisible } from './motion'
import { SampleIngestion } from './SampleIngestion'
import { samplePassages } from './samplePassages'
import { sampleRepository } from './sampleWiki'
import { WikiSketch } from './WikiSketch'

// How long each step stays on screen while the section plays, in milliseconds.
const durations = [10_000, 11_000, 14_000, 16_000]
const tick = 100
const icons = [UploadSimpleIcon, ScissorsIcon, DatabaseIcon, TreeStructureIcon]

/** One element of a stage, appearing after `delay` milliseconds when the stage opens. */
function Item({ delay, className = '', children }: { delay: number; className?: string; children: ReactNode }) {
  return <div className={`rise-in ${className}`} style={{ animationDelay: `${delay}ms` }}>{children}</div>
}

/** Step 1: the three documents and the repository of the example arrive in the library. */
function SourcesStage() {
  const { t } = useI18n()
  const how = t.landing.how
  const sources = [
    { icon: FilePdfIcon, name: t.landing.story.fileName, detail: how.sourceDetails[0] },
    { icon: FileMdIcon, name: `${t.landing.sample.documents[1]}.md`, detail: how.sourceDetails[1] },
    { icon: FileMdIcon, name: `${t.landing.sample.documents[2]}.md`, detail: how.sourceDetails[2] },
    { icon: GitBranchIcon, name: sampleRepository, detail: how.sourceDetails[3] },
  ]
  return <div className="space-y-3">
    <Item delay={0} className="flex items-center gap-3 rounded-panel border border-dashed border-line bg-surface p-4 text-sm text-muted">
      <UploadSimpleIcon size={22} className="shrink-0 text-accent" aria-hidden />{how.drop}
    </Item>
    <ul className="space-y-2">
      {sources.map(({ icon: Icon, name, detail }, index) => <li key={name}>
        <Item delay={500 + index * 650} className="flex items-center gap-3 rounded-control border border-line bg-surface px-4 py-3">
          <Icon size={22} className="shrink-0 text-ink" aria-hidden />
          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{name}</span><span className="block text-xs text-muted">{detail}</span></span>
          <span className="how-check inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent" style={{ animationDelay: `${900 + index * 650}ms` }}><CheckCircleIcon size={17} weight="fill" aria-hidden />{how.added}</span>
        </Item>
      </li>)}
    </ul>
    <Item delay={3300} className="flex items-center gap-2 pt-1 text-sm text-muted"><GitBranchIcon size={17} className="shrink-0 text-accent" aria-hidden />{t.landing.repositoriesText}</Item>
  </div>
}

// A few lines of the example's code, cut into two overlapping passages as code is cut: by lines.
const policyLines = [
  'export const maxRemoteDaysPerWeek = 3',
  '',
  'export function canWorkRemotely(',
  '  employee: Employee, week: RemoteDay[],',
  ') {',
  '  if (employee.onTrialPeriod) return false',
  '  if (!employee.managerAgreement) return false',
  '  return week.length < maxRemoteDaysPerWeek',
  '}',
]
const firstLine = 40
const codeChunks = [[0, 5], [4, 9]] as const

/** Step 2: the handbook cut into short passages, and a code file cut into overlapping line ranges. */
function PassagesStage() {
  const { t } = useI18n()
  const how = t.landing.how
  const texts = t.landing.sample.passages[0].slice(0, 3)
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
    <div className="min-w-0 space-y-2">
      <Item delay={0}><SourceHeader title={t.landing.story.fileName} /></Item>
      {texts.map((text, index) => <PassageCard key={text} label={t.explore.passage(index + 1)} className="rise-in" style={{ animationDelay: `${400 + index * 700}ms` }}>{text}</PassageCard>)}
      <Item delay={2600} className="text-xs text-muted">{how.overlap}</Item>
    </div>
    <div className="min-w-0 space-y-2">
      <Item delay={1200}><SourceHeader title="RemoteWorkPolicy.ts" repository={sampleRepository} path="RemoteWorkPolicy.ts" /></Item>
      {codeChunks.map(([from, to], index) => <CodePassageCard key={from} content={policyLines.slice(from, to).join('\n')} firstLine={firstLine + from}
        className="rise-in" style={{ animationDelay: `${1700 + index * 800}ms` }} />)}
    </div>
  </div>
}

/**
 * Step 3: the real indexing card at work, then the passages placed on the map by meaning. The card has the whole
 * width, so its ring, its figures and its steps stay side by side as in the app.
 */
function IndexStage() {
  const { t } = useI18n()
  const passages = useMemo<Passage[]>(() => samplePassages(t.landing.sample, ''), [t.landing.sample])
  const colorOf = (documentId: number) => documentColors[(documentId - 1) % documentColors.length]
  return <div className="space-y-6">
    <Item delay={0}><SampleIngestion /></Item>
    <Item delay={700} className="grid grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-3 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] sm:items-end">
      <div className="min-w-0">
        <p className="eyebrow">{t.explore.mapTitle}</p>
        <PassageMap passages={passages} searched="" selectedId={null} onSelect={() => {}} colorOf={colorOf} score={passage => t.explore.passage(passage.index + 1)} className="how-map mt-3 h-44" />
      </div>
      <p className="text-xs leading-5 text-muted sm:pb-1">{t.landing.followText}</p>
    </Item>
  </div>
}

/** Step 4: the wiki written from the documents and the code, page by page; beside the steps, it fills the stage. */
function WikiStage() {
  const wide = useMediaQuery('(min-width: 1024px)')
  return <Item delay={0} className="flex-1"><WikiSketch fill={wide} /></Item>
}

const stages = [SourcesStage, PassagesStage, IndexStage, WikiStage]

/**
 * The four steps from a file to a trusted answer. While on screen, the steps play in turn and the stage shows the
 * component at work in the current step; a step can be chosen at any time. Without motion, the first step stands
 * still and every step opens on a click.
 */
export function HowItWorks() {
  const { t } = useI18n()
  const steps = t.landing.indexing
  const [animated] = useState(canAnimate)
  const [ref, visible] = useVisible<HTMLDivElement>()
  const [paused, setPaused] = useState(false)
  const [{ active, elapsed }, setPosition] = useState({ active: 0, elapsed: 0 })
  const playing = animated && visible && !paused
  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(() => setPosition(current => current.elapsed + tick >= durations[current.active]
      ? { active: (current.active + 1) % durations.length, elapsed: 0 }
      : { active: current.active, elapsed: current.elapsed + tick }), tick)
    return () => window.clearInterval(timer)
  }, [playing])
  const Stage = stages[active]
  // On wide screens the stage stands beside the steps; on narrow ones, right under the current step. It is rendered
  // once either way, since its animations run on timers.
  const wide = useMediaQuery('(min-width: 1024px)')
  // The wiki is drawn on white, as on the real wiki page, in the same frame.
  const stage = <section aria-label={steps[active].title}
    className={`flex min-w-0 flex-col rounded-panel border border-line p-5 sm:p-7 ${active === 3 ? 'bg-surface' : 'bg-canvas'} ${wide ? 'min-h-[26rem]' : 'mt-2'}`}>
    <Stage key={active} />
  </section>
  return <div ref={ref} className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]">
    <div>
      {animated && <div className="mb-2 flex justify-end">
        <IconButton label={paused ? t.landing.story.play : t.landing.story.pause} onClick={() => setPaused(value => !value)}>{paused ? <PlayIcon size={18} /> : <PauseIcon size={18} />}</IconButton>
      </div>}
      <ol className="space-y-2" aria-label={t.landing.how.steps}>
        {steps.map((step, index) => { const Icon = icons[index]; const current = index === active; return <li key={step.title}>
          <button type="button" aria-current={current ? 'step' : undefined} onClick={() => setPosition({ active: index, elapsed: 0 })}
            className={`relative w-full overflow-hidden rounded-panel border p-4 text-left transition-colors ${current ? 'border-accent/40 bg-surface' : 'border-transparent hover:bg-subtle'}`}>
            <span className="flex items-center gap-3">
              <span className={`flex size-9 shrink-0 items-center justify-center rounded-full border transition-colors ${current ? 'border-accent bg-accent text-white' : 'border-line bg-surface text-accent'}`}><Icon size={18} aria-hidden /></span>
              <span className="min-w-0"><span className="block text-[11px] font-semibold tracking-widest text-accent">0{index + 1}</span><span className="block font-semibold">{step.title}</span></span>
            </span>
            <span className={`mt-2 block text-sm leading-6 text-muted ${current ? '' : 'hidden lg:block lg:line-clamp-2'}`}>{step.text}</span>
            {current && animated && <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 bg-line"><span className="block h-full bg-accent transition-[width] duration-100 ease-linear" style={{ width: `${elapsed / durations[active] * 100}%` }} /></span>}
          </button>
          {current && !wide && stage}
        </li> })}
      </ol>
    </div>
    {wide && stage}
  </div>
}
