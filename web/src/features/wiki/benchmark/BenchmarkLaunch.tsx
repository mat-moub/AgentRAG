import { useEffect, useState } from 'react'
import { CoinsIcon, HandPalmIcon, ListChecksIcon, WalletIcon, WarningIcon } from '@phosphor-icons/react'
import type { Icon } from '@phosphor-icons/react'
import * as api from '../../../api'
import { Button, Dialog, DialogFooter } from '../../../components/ui'
import { formatNumber, formatEuros, useI18n } from '../../../i18n'
import { formatCost, minQuestions } from './benchmarkMeasures'
import { IconLine } from './IconLine'

/** Confirms a benchmark with what it should cost, what stops it and what is left of the AI budget. */
export function BenchmarkLaunch({ estimate, building, busy, onConfirm, onClose }: {
  estimate: api.BenchmarkEstimate | null; building: boolean; busy: boolean; onConfirm: () => void; onClose: () => void
}) {
  const { t } = useI18n()
  const b = t.benchmark
  const [usage, setUsage] = useState<api.Usage | null>(null)
  // The budget only informs: the server checks it again, so a failure to read it hides the line.
  useEffect(() => {
    const controller = new AbortController()
    api.getUsage(controller.signal).then(setUsage).catch(() => {})
    return () => controller.abort()
  }, [])
  if (!estimate) return null
  const { questions, costUsd, availableUsd, limit } = estimate
  const refused = questions > 0 && availableUsd < costUsd / questions
  const lines: [Icon, string, string][] = [
    [ListChecksIcon, b.questionCount, formatNumber(questions)], [CoinsIcon, b.estimatedCost, `≈ ${formatCost(costUsd)}`], [HandPalmIcon, b.stopsAt, formatCost(availableUsd)]]
  if (usage && !usage.unlimited) lines.push([WalletIcon, b.budgetLine(usage.ai.windowDays), `${formatEuros(usage.ai.spentUsd)} / ${formatEuros(usage.ai.budgetUsd)}`])
  const warnings = [refused && b.refused[limit], !refused && availableUsd < costUsd && b.notAll, questions < minQuestions && b.fewQuestions(minQuestions), building && b.afterBuild]
    .filter(warning => !!warning)
  return <Dialog title={b.launch} onClose={onClose} dismissible={!busy}>
    <dl className="divide-y divide-line border-y border-line text-sm">{lines.map(([icon, label, value]) =>
      <div key={label} className="flex justify-between gap-4 py-3"><dt><IconLine icon={icon} className="text-muted">{label}</IconLine></dt><dd className="text-right font-medium tabular-nums">{value}</dd></div>)}</dl>
    {warnings.length > 0 && <ul className="mt-3 space-y-1.5 text-sm leading-6">{warnings.map(warning => <li key={String(warning)}><IconLine icon={WarningIcon}>{warning}</IconLine></li>)}</ul>}
    <DialogFooter><Button variant="secondary" disabled={busy} onClick={onClose}>{t.common.cancel}</Button><Button busy={busy} disabled={refused || questions === 0} onClick={onConfirm}>{b.start}</Button></DialogFooter>
  </Dialog>
}
