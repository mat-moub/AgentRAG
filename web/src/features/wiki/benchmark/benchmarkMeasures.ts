import type { BenchmarkAnswer, MeasuredQuestion } from '../../../api'
import { formatNumber } from '../../../i18n'

export type Measure = 'time' | 'searches' | 'tokens' | 'cost'
export const measures: Measure[] = ['time', 'searches', 'tokens', 'cost']

/** The most questions the server asks in one benchmark, and the fewest that can give a verdict. */
export const maxActiveQuestions = 12
export const minQuestions = 4

/** Relative gap up to which two values count as the same, as in the server's verdict on time. */
const SAME = 0.1

const read: Record<Measure, (answer: BenchmarkAnswer) => number> = {
  time: answer => answer.durationMs, searches: answer => answer.toolCalls, tokens: answer => answer.inputTokens, cost: answer => answer.costUsd,
}

/** US dollars with the digits a small cost needs: an answer often costs less than a cent. */
export const formatCost = (value: number) =>
  formatNumber(value, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: value > 0 && value < 0.1 ? 4 : 2 })

/** A value of one measure, with its unit. */
export function formatMeasure(measure: Measure, value: number) {
  if (measure === 'time') return `${formatNumber(value / 1000, { maximumFractionDigits: value < 10_000 ? 1 : 0 })}\u00a0s`
  if (measure === 'tokens') return formatNumber(value, { notation: 'compact', maximumFractionDigits: 1 })
  return measure === 'cost' ? formatCost(value) : formatNumber(value, { maximumFractionDigits: 1 })
}

export interface Gain {
  question: MeasuredQuestion; without: number; with: number
  /** What the graph saves; negative when it takes more. */
  saved: number
  /** True for a gap too small to mean anything. */
  same: boolean
}

export function gains(questions: MeasuredQuestion[], measure: Measure): Gain[] {
  return questions.map(question => {
    const [without, withGraph] = [read[measure](question.withoutGraph), read[measure](question.withGraph)]
    const saved = without - withGraph
    return { question, without, with: withGraph, saved, same: Math.abs(saved) <= without * SAME }
  })
}

/** The axis shared by every row: the share of its width left of zero, and the value its whole width stands for. */
export function gainScale(rows: Gain[]) {
  const right = Math.max(0, ...rows.map(row => row.saved))
  const left = Math.max(0, ...rows.map(row => -row.saved))
  const span = left + right || 1
  return { zero: left / span, span }
}

/** What the graph adds to a value or takes from it, with its sign: "−26 s", "+4 s", or "=" for no change. */
export const formatGap = (measure: Measure, added: number) => added === 0 ? '=' : `${added > 0 ? '+' : '\u2212'}${formatMeasure(measure, Math.abs(added))}`

/** The same as a share of the value without the graph: "−47 %". */
export function formatChange(without: number, withGraph: number) {
  const change = without > 0 ? Math.round(100 * (withGraph - without) / without) / 100 : 0
  return change === 0 ? '=' : `${change > 0 ? '+' : '\u2212'}${formatNumber(Math.abs(change), { style: 'percent' })}`
}

const median = (values: number[]) => {
  const sorted = values.toSorted((a, b) => a - b)
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.ceil((sorted.length - 1) / 2)]) / 2
}

/** Median times with the graph in two benchmarks, over the questions both asked with the same facts; null when there are none. */
export function compareRuns(previous: MeasuredQuestion[], current: MeasuredQuestion[]) {
  const key = (question: MeasuredQuestion) => JSON.stringify([question.text, question.expectedFacts])
  const before = new Map(previous.map(question => [key(question), question.withGraph.durationMs]))
  const common = current.filter(question => before.has(key(question)))
  if (common.length === 0) return null
  return { questions: common.length, before: median(common.map(question => before.get(key(question))!)), after: median(common.map(question => question.withGraph.durationMs)) }
}

export const formatShare = (found: number, total: number) => `${formatNumber(found)}/${formatNumber(total)}`

/** Facts found without then with the graph, once when they are the same. */
export const formatFacts = (without: number, withGraph: number, total: number) =>
  without === withGraph ? formatShare(withGraph, total) : `${formatShare(without, total)} → ${formatShare(withGraph, total)}`
