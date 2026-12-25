import type { ReactNode } from 'react'
import { ChartBarHorizontalIcon, ChatCircleTextIcon, GitDiffIcon, LockSimpleIcon, SparkleIcon, WalletIcon } from '@phosphor-icons/react'
import type { Icon } from '@phosphor-icons/react'
import type { BenchmarkQuestion } from '../../../api'
import { Button } from '../../../components/ui'
import { useI18n } from '../../../i18n'
import { minQuestions } from './benchmarkMeasures'
import { IconLine } from './IconLine'

/** Before the first benchmark: what it does in four short lines, and the next thing to do. */
export function BenchmarkIntro({ questions, canWrite, launch, busy, onQuestions, onPropose }: {
  questions: BenchmarkQuestion[]; canWrite: boolean; launch: ReactNode; busy: boolean; onQuestions: () => void; onPropose: () => void
}) {
  const { t } = useI18n()
  const b = t.benchmark
  const lines: [Icon, string][] = [[ChatCircleTextIcon, b.introQuestions(minQuestions)], [GitDiffIcon, b.introTrials], [ChartBarHorizontalIcon, b.introMeasures], [WalletIcon, b.introBudget]]
  return <div className="space-y-6 pt-2">
    <h3 className="text-2xl leading-tight font-semibold tracking-tight text-balance">{b.introTitle}</h3>
    <ul className="space-y-3.5">{lines.map(([Shape, text]) => <li key={text} className="flex items-center gap-3"><Shape size={22} className="shrink-0 text-muted" aria-hidden />{text}</li>)}</ul>
    {!canWrite ? <p className="text-sm text-muted"><IconLine icon={LockSimpleIcon}>{b.readOnly}</IconLine></p>
      : questions.some(question => question.enabled) ? <div className="flex flex-wrap gap-2">{launch}<Button variant="secondary" onClick={onQuestions}>{b.reviewQuestions}</Button></div>
        : <div className="flex flex-wrap gap-2"><Button busy={busy} onClick={onPropose}><SparkleIcon size={18} aria-hidden />{b.proposeQuestions}</Button>
          <Button variant="secondary" disabled={busy} onClick={onQuestions}>{b.writeQuestions}</Button></div>}
  </div>
}
