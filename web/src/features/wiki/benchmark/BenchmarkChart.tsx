import { useState } from 'react'
import type { CSSProperties } from 'react'
import { CaretRightIcon } from '@phosphor-icons/react'
import type { MeasuredQuestion } from '../../../api'
import { useI18n } from '../../../i18n'
import { formatFacts, formatGap, formatMeasure, gainScale, gains, measures } from './benchmarkMeasures'
import type { Gain, Measure } from './benchmarkMeasures'
import { measureIcons } from './measureIcons'

/** Room kept on each side of the axis for the value written at the end of a bar. */
const LABEL_ROOM: Record<Measure, string> = { time: '4.5rem', searches: '3.5rem', tokens: '4.5rem', cost: '6.5rem' }
const grid = 'grid grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-x-4 gap-y-1.5 lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)_6.5rem_1rem] lg:gap-x-5'
const plotArea = 'relative col-span-3 row-start-2 lg:col-span-1 lg:row-start-auto'

/** One bar per question around its value without the graph: right of the line the graph does better, left of it worse. */
export function BenchmarkChart({ questions, onOpen }: { questions: MeasuredQuestion[]; onOpen: (question: MeasuredQuestion) => void }) {
  const { t } = useI18n()
  const b = t.benchmark
  const [measure, setMeasure] = useState<Measure>('time')
  const rows = gains(questions, measure)
  const { zero, span } = gainScale(rows)
  const axis = { '--room': LABEL_ROOM[measure], '--width': 'calc(100% - 2 * var(--room))', '--zero': `calc(var(--room) + var(--width) * ${zero})` } as CSSProperties
  return <div>
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
      <h3 className="text-lg font-semibold tracking-tight">{b.byQuestion}</h3>
      <div role="group" aria-label={b.shownMeasure} className="flex gap-1 rounded-lg bg-subtle p-1">{measures.map(name => {
        const Shape = measureIcons[name]
        return <button key={name} type="button" aria-pressed={name === measure} onClick={() => setMeasure(name)}
          className={`relative inline-flex min-h-9 items-center gap-1.5 rounded-control px-2.5 text-sm font-medium transition-colors after:absolute after:-inset-y-1 after:inset-x-0 sm:px-3.5 ${name === measure ? 'bg-surface shadow-sm' : 'text-muted hover:text-ink'}`}><Shape size={16} className="max-sm:hidden" aria-hidden />{b.measures[name]}</button>
      })}</div>
    </div>
    <div className={`${grid} pt-4 text-sm text-muted`}>
      <span className="max-lg:col-span-3">{b.withoutToWith}</span>
      <div style={axis} className={`${plotArea} h-6`}>
        <span className="absolute whitespace-nowrap" style={{ right: 'calc(100% - var(--zero) + 0.75rem)' }}>← {b.worse[measure]}</span>
        <span className="absolute font-medium whitespace-nowrap text-ink" style={{ left: 'calc(var(--zero) + 0.25rem)' }}>{b.better[measure]} →</span>
      </div>
      <span className="text-right max-lg:hidden">{b.factsFound}</span>
    </div>
    <ul>{rows.map(row => <li key={row.question.position} className="border-b border-line"><Row row={row} measure={measure} axis={axis} span={span} onOpen={() => onOpen(row.question)} /></li>)}</ul>
  </div>
}

function Row({ row, measure, axis, span, onOpen }: { row: Gain; measure: Measure; axis: CSSProperties; span: number; onOpen: () => void }) {
  const { t } = useI18n()
  const b = t.benchmark
  const { question, saved, same } = row
  const length = `var(--width) * ${Math.abs(saved) / span}`
  const [bar, text]: CSSProperties[] = saved < 0
    ? [{ right: 'calc(100% - var(--zero))', width: `calc(${length})` }, { right: `calc(100% - var(--zero) + ${length} + 0.5rem)` }]
    : [{ left: 'calc(var(--zero) + 1px)', width: `calc(${length})` }, { left: `calc(var(--zero) + ${length} + 0.6rem)` }]
  const colour = same ? 'bg-muted/60' : saved > 0 ? 'bg-chart-teal' : 'bg-chart-terracotta'
  const [before, after] = [question.withoutGraph.foundFacts.length, question.withGraph.foundFacts.length]
  return <button type="button" onClick={onOpen} className={`${grid} min-h-14 w-full py-2.5 text-left transition-colors hover:bg-subtle`}>
    <span className="min-w-0 text-[14.5px] leading-5 break-words">{question.text}
      <small className="mt-0.5 block text-[13px] text-muted tabular-nums">{formatMeasure(measure, row.without)} → {formatMeasure(measure, row.with)}</small></span>
    <span style={axis} className={`${plotArea} h-8`}>
      <span aria-hidden className="absolute top-0.5 -bottom-2.5 w-px lg:-top-2.5 bg-muted/45" style={{ left: 'var(--zero)' }} />
      <span aria-hidden className={`absolute top-2 h-4 ${saved < 0 ? 'rounded-l' : 'rounded-r'} ${colour}`} style={bar} />
      <span className={`absolute top-1/2 -translate-y-1/2 text-[13px] whitespace-nowrap tabular-nums ${same ? 'text-muted' : 'font-medium'}`} style={text}>{formatGap(measure, -saved)}</span>
    </span>
    <span className="text-right text-[13px] tabular-nums"><span className="sr-only">{b.factsFound} </span>{formatFacts(before, after, question.expectedFacts.length)}</span>
    <CaretRightIcon size={16} className="text-muted" aria-hidden />
  </button>
}
