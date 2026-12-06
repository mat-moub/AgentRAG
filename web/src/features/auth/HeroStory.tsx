import { useEffect, useMemo, useState } from 'react'
import { ArrowUpIcon, FilePdfIcon, FileTextIcon, GitBranchIcon, PauseIcon, PlayIcon, QuotesIcon } from '@phosphor-icons/react'
import { Brand } from '../../components/Brand'
import { ProgressRing } from '../../components/ProgressRing'
import { IconButton } from '../../components/ui'
import { useI18n } from '../../i18n'
import { documentColors } from '../workspace/passageMap'
import { canAnimate, useVisible } from './motion'
import { clusterPoints } from './samplePassages'
import { sampleRepository } from './sampleWiki'

/**
 * The story, one held pose per scene: empty library, the file arrives, it is cut into passages, the passages settle on
 * the map, a question is typed, the answer cites its passages. Elements glide between poses through CSS transitions.
 */
const scenes = [900, 2000, 2200, 2800, 3000, 4800]
const answerScene = scenes.length - 1
const frame = 60
// The passages of the new document (first cluster, blue as in the Explore demo) and of the two already in the library.
const points = clusterPoints(18, 4, 3)
const colour = (cluster: number) => documentColors[cluster]
// The two passages the answer cites: the first point of the first two texts of the new document.
const cited = [0, 1].map(text => points.findIndex(point => point.cluster === 0 && point.text === text))
const passageCount = 48
// Points fill the map between these margins, in percent, as Explore fits its map to the passages.
const fit = (axis: 'x' | 'y', from: number, to: number) => {
  const values = points.map(point => point[axis])
  const min = Math.min(...values), max = Math.max(...values)
  return (value: number) => from + (value - min) / (max - min) * (to - from)
}
const fitX = fit('x', 12, 88), fitY = fit('y', 84, 16)
// Bars of the document page, grouped by passage: widths in percent.
const sheet = [[96, 88, 64], [92, 74], [98, 90, 52], [86, 70]]

export function HeroStory() {
  const { t } = useI18n()
  const story = t.landing.story
  const [animated] = useState(canAnimate)
  const [ref, visible] = useVisible<HTMLElement>()
  const [paused, setPaused] = useState(false)
  // Without animation, the last pose stands still: the whole story is told by it.
  const [{ scene, tick }, setPosition] = useState(() => animated ? { scene: 0, tick: 0 } : { scene: answerScene, tick: 1000 })
  const playing = animated && visible && !paused
  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(() => setPosition(current => (current.tick + 1) * frame >= scenes[current.scene]
      ? { scene: (current.scene + 1) % scenes.length, tick: 0 }
      : { scene: current.scene, tick: current.tick + 1 }), frame)
    return () => window.clearInterval(timer)
  }, [playing])
  const elapsed = tick * frame
  const percent = scene > 3 ? 100 : scene === 3 ? Math.min(100, Math.round(elapsed / 1900 * 100)) : 0
  const typed = scene === 4 ? story.question.slice(0, Math.max(0, Math.floor((elapsed - 250) / 42))) : ''
  // The loop fades out at the end of the answer and starts again from the empty library.
  const ending = animated && scene === answerScene && elapsed > scenes[answerScene] - 600
  const on = (from: number, to = scenes.length) => scene >= from && scene < to
  const step = Math.max(0, scene - 1)
  const dots = useMemo(() => points.map((point, index) => ({ ...point, index, left: fitX(point.x), top: fitY(point.y) })), [])

  return <figure ref={ref} className="story">
    <div role="img" aria-label={t.landing.heroAlt} className="overflow-hidden rounded-panel border border-line bg-surface shadow-[0_24px_60px_-32px_rgb(37_39_36/0.35)]">
      <div className={`story-stage grid aspect-[2/3] sm:aspect-[4/3] md:aspect-[16/9] lg:grid-cols-[13rem_minmax(0,1fr)] ${scene === 0 ? 'story-reset' : ''} ${ending ? 'opacity-0' : 'opacity-100'}`}>
        <aside className="hidden flex-col gap-4 border-r border-line bg-canvas p-5 lg:flex">
          <Brand compact />
          <p className="eyebrow mt-2">{story.documents}</p>
          <ul className="space-y-1.5 text-xs">
            <li className={`story-move flex items-center gap-2 rounded-control px-2 py-2 ${on(1) ? 'opacity-100' : '-translate-y-3 opacity-0'} ${on(1, 4) ? 'bg-accent/10 text-accent' : ''}`}>
              <FileTextIcon size={16} aria-hidden className="shrink-0" />
              <span className="min-w-0"><span className="block truncate font-medium">{story.fileName}</span>
                <span className="block text-[11px] text-muted tabular-nums">{scene >= 3 ? story.passages(Math.round(passageCount * percent / 100)) : '…'}</span></span>
            </li>
            {story.library.map((name, index) => <li key={name} className="flex items-center gap-2 px-2 py-2">
              <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: colour(index + 1) }} />
              <span className="truncate">{name}</span>
            </li>)}
            {/* The repository whose code applies the documents: code is found word for word, so it has no point on the map. */}
            <li className="flex items-center gap-2 px-2 py-2 text-muted"><GitBranchIcon size={14} aria-hidden className="shrink-0" /><span className="truncate">{sampleRepository}</span></li>
          </ul>
        </aside>

        <div className="grid grid-cols-[minmax(0,1fr)] min-h-0 grid-rows-[3fr_2fr] gap-4 p-4 md:grid-cols-2 md:grid-rows-1 md:gap-6 md:p-6">
          <div className="relative min-h-0">
            {/* The document page: its lines group into passages, then the passages leave for the map. */}
            <div className={`story-move absolute inset-0 rounded-control border border-line bg-canvas p-4 ${on(1, 4) ? 'opacity-100' : 'opacity-0'} ${on(1) ? '' : 'translate-y-4'}`}>
              <p className="flex items-center gap-2 text-xs font-medium"><FilePdfIcon size={16} className="shrink-0 text-accent" aria-hidden /><span className="truncate">{story.fileName}</span></p>
              <div className="mt-4 space-y-2.5">
                {sheet.map((bars, group) => <div key={bars.join('-')} className={`story-move rounded-[4px] border-l-2 py-1 ${scene >= 2 ? 'border-accent bg-accent/5 pl-2.5' : 'border-transparent pl-0'} ${scene >= 3 ? 'translate-x-1/2 scale-50 opacity-0' : ''}`}
                  style={{ transform: scene === 2 ? `translateY(${group * 6}px)` : undefined, transitionDelay: `${scene >= 3 ? group * 110 : group * 70}ms` }}>
                  {bars.map(width => <span key={width} className="mt-1.5 block h-1.5 rounded-full bg-ink/15 first:mt-0" style={{ width: `${width}%` }} />)}
                </div>)}
              </div>
            </div>
            {/* The conversation: the question is typed, then the answer cites two passages. */}
            <div className={`story-move absolute inset-0 flex flex-col justify-end gap-3 ${on(4) ? 'opacity-100' : 'pointer-events-none translate-y-3 opacity-0'}`}>
              <div className={`story-move ml-auto max-w-[85%] rounded-panel bg-subtle px-3 py-2 text-xs leading-5 ${scene === answerScene ? 'opacity-100' : 'translate-y-2 opacity-0'}`}>{story.question}</div>
              <div className="space-y-2 text-xs leading-5 md:text-[13px] md:leading-6">
                {story.answer.map((line, index) => <p key={line} className={`story-move ${scene === answerScene ? 'opacity-100' : 'translate-y-2 opacity-0'}`} style={{ transitionDelay: scene === answerScene ? `${400 + index * 550}ms` : '0ms' }}>
                  {line} <span className="story-cite inline-flex size-[1.15rem] items-center justify-center rounded-full bg-accent text-[10px] font-semibold text-white align-[1px]">{index + 1}</span>
                </p>)}
                <ul className={`story-move hidden space-y-1 border-t border-line pt-2 text-[11px] text-muted md:block ${scene === answerScene ? 'opacity-100' : 'opacity-0'}`} style={{ transitionDelay: scene === answerScene ? '1500ms' : '0ms' }}>
                  {[3, 8].map((passage, index) => <li key={passage} className="flex items-center gap-1.5"><QuotesIcon size={12} aria-hidden className="text-accent" />{index + 1} · {story.source(passage)}</li>)}
                </ul>
              </div>
              <div className="flex items-center gap-2 rounded-control border border-line bg-surface px-3 py-2 text-xs">
                <span className={`min-w-0 flex-1 truncate ${typed ? '' : 'text-muted'}`}>{scene === 4 ? typed : story.ask}{scene === 4 && <span className="story-caret ml-px inline-block h-3.5 w-px translate-y-0.5 bg-ink" />}</span>
                <span className={`flex size-6 shrink-0 items-center justify-center rounded-full transition-colors ${scene === 4 && typed.length === story.question.length ? 'bg-accent text-white' : 'bg-subtle text-muted'}`}><ArrowUpIcon size={13} aria-hidden /></span>
              </div>
            </div>
          </div>

          {/* The passage map: the library's two documents are there; the new one's passages fly in from the page. */}
          <div className="relative min-h-0 overflow-hidden rounded-control border border-line bg-canvas">
            <p className="eyebrow absolute top-3 left-3">{story.map}</p>
            <div className={`story-move absolute top-1 right-1 origin-top-right scale-[0.45] ${scene === 3 ? 'opacity-100' : 'opacity-0'}`}><ProgressRing percent={percent} label={story.map} /></div>
            {dots.map(dot => {
              const fresh = dot.cluster === 0
              const shown = !fresh || scene >= 3
              const citation = cited.indexOf(dot.index)
              const dim = scene === answerScene && citation < 0
              return <span key={dot.index} className="story-move absolute size-2.5 -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${dot.left}%`, top: `${dot.top}%`, transitionDelay: scene === 3 && fresh ? `${dot.index * 45}ms` : scene === answerScene ? '1300ms' : '0ms' }}>
                <span className={`story-move block size-full rounded-full ${shown ? '' : '-translate-x-[180px] scale-50'} ${citation >= 0 && scene === answerScene ? 'ring-1 ring-ink ring-offset-2 ring-offset-canvas' : ''}`}
                  style={{ backgroundColor: colour(dot.cluster), opacity: !shown ? 0 : dim ? 0.3 : fresh ? 0.9 : 0.55, transitionDelay: 'inherit' }} />
                {citation >= 0 && <span className={`story-move absolute -top-5 left-1/2 flex size-4 -translate-x-1/2 items-center justify-center rounded-full bg-accent text-[9px] font-semibold text-white ${scene === answerScene ? 'opacity-100' : 'scale-50 opacity-0'}`} style={{ transitionDelay: 'inherit' }}>{citation + 1}</span>}
              </span>
            })}
          </div>
        </div>
      </div>
    </div>
    <figcaption className="mt-4 flex items-center justify-between gap-4">
      <ol aria-hidden="true" className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
        {story.steps.map((label, index) => <li key={label} className={`flex items-center gap-1.5 transition-colors duration-500 ${index === step ? 'font-medium text-ink' : ''}`}>
          <span className={`size-1.5 rounded-full transition-colors duration-500 ${index <= step ? 'bg-accent' : 'bg-line'}`} />{label}
        </li>)}
      </ol>
      {animated && <IconButton label={paused ? story.play : story.pause} onClick={() => setPaused(value => !value)}>{paused ? <PlayIcon size={18} /> : <PauseIcon size={18} />}</IconButton>}
    </figcaption>
  </figure>
}
