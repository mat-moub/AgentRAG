import { CheckIcon, XIcon } from '@phosphor-icons/react'
import Markdown from 'react-markdown'
import type { BenchmarkAnswer, MeasuredQuestion } from '../../../api'
import { Dialog } from '../../../components/ui'
import { useI18n } from '../../../i18n'
import { StepRow } from '../../chat/AgentSteps'
import { formatMeasure, measures } from './benchmarkMeasures'
import type { Measure } from './benchmarkMeasures'
import { IconLine } from './IconLine'
import { measureIcons } from './measureIcons'

/** The two answers to a question side by side: the facts each one states, the steps it took and its text. */
export function BenchmarkAnswers({ question, onClose }: { question: MeasuredQuestion; onClose: () => void }) {
  const { t } = useI18n()
  const b = t.benchmark
  const { withoutGraph, withGraph } = question
  const cited = withoutGraph.sourceCited !== null && withGraph.sourceCited !== null
  const checks = question.expectedFacts.map((fact, index) => ({ key: `${index}`, label: fact, without: withoutGraph.foundFacts.includes(index), with: withGraph.foundFacts.includes(index) }))
  if (cited) checks.push({ key: 'source', label: b.sourceCited, without: withoutGraph.sourceCited === true, with: withGraph.sourceCited === true })
  return <Dialog title={question.text} onClose={onClose} wide>
    <table className="w-full text-sm">
      <thead><tr className="border-b border-line text-muted"><th scope="col" className="py-2.5 text-left font-medium">{b.expectedFacts}</th>
        {[b.without, b.with].map(label => <th key={label} scope="col" className="w-20 py-2.5 text-center font-medium sm:w-28">{label}</th>)}</tr></thead>
      <tbody>{checks.map(check => <tr key={check.key} className="border-b border-line"><th scope="row" className="py-2.5 pr-3 text-left font-normal break-words">{check.label}</th>
        <Found found={check.without} /><Found found={check.with} /></tr>)}</tbody>
    </table>
    <div className="mt-6 grid gap-8 md:grid-cols-2"><Answer title={b.without} answer={withoutGraph} /><Answer title={b.with} answer={withGraph} /></div>
  </Dialog>
}

function Found({ found }: { found: boolean }) {
  const { t } = useI18n()
  return <td className="py-2.5 text-center">{found ? <CheckIcon size={18} className="inline" aria-hidden /> : <XIcon size={18} className="inline text-danger" aria-hidden />}
    <span className="sr-only">{found ? t.benchmark.found : t.benchmark.missing}</span></td>
}

function Answer({ title, answer }: { title: string; answer: BenchmarkAnswer }) {
  const { t } = useI18n()
  const b = t.benchmark
  const values: Record<Measure, number> = { time: answer.durationMs, searches: answer.toolCalls, tokens: answer.inputTokens, cost: answer.costUsd }
  return <section aria-label={title} className="min-w-0 space-y-3">
    <div><h3 className="font-semibold">{title}</h3><p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted tabular-nums">{measures.map(measure =>
      <IconLine key={measure} icon={measureIcons[measure]}><span className="sr-only">{b.measures[measure]} </span>{formatMeasure(measure, values[measure])}</IconLine>)}</p></div>
    {answer.steps.length > 0 && <ol className="ml-1 border-l border-line pl-4 text-[13px] leading-5">{answer.steps.map(({ step, ms }) => <StepRow key={step.id} step={step} time={formatMeasure('time', ms)} />)}</ol>}
    {/* The answer is model output: no HTML, no remote image, no link to follow. */}
    <div className="rounded-control border border-line bg-surface p-4"><div className="answer !text-sm !leading-6"><Markdown skipHtml disallowedElements={['img', 'a']} unwrapDisallowed>{answer.answer}</Markdown></div></div>
  </section>
}
