import { useEffect, useState } from 'react'
import * as api from '../../api'
import { formatEuros, useI18n } from '../../i18n'

/** The caller's plan and what is left of it: the AI budget over its rolling window and the number of wikis. */
export function UsageSummary() {
  const { t } = useI18n()
  const [usage, setUsage] = useState<api.Usage | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    api.getUsage(controller.signal).then(setUsage).catch(e => { if (!controller.signal.aborted) setError(api.errorMessage(e)) })
    return () => controller.abort()
  }, [])

  if (error) return <p role="alert" className="text-xs leading-5 text-danger">{error}</p>
  if (!usage) return <p role="status" className="text-xs text-muted">{t.usage.loading}</p>
  const { budgetUsd, spentUsd, windowDays } = usage.ai
  const share = budgetUsd > 0 ? Math.min(100, Math.round(100 * spentUsd / budgetUsd)) : 100
  return <section aria-label={t.usage.title} className="space-y-3">
    <h3 className="text-xs font-medium text-muted">{t.usage.title} · {t.usage.plan(usage.plan)}</h3>
    {usage.unlimited ? <p className="text-xs leading-5 text-muted">{t.usage.unlimited}</p> : <>
      <div className="space-y-1.5">
        <div className="flex items-baseline justify-between gap-2 text-sm"><span>{t.usage.aiBudget}</span><span className="tabular-nums">{t.usage.spent(formatEuros(spentUsd), formatEuros(budgetUsd))}</span></div>
        <div role="progressbar" aria-label={t.usage.aiBudget} aria-valuemin={0} aria-valuemax={100} aria-valuenow={share} className="h-2 overflow-hidden rounded-full bg-subtle">
          <div className={`h-full rounded-full ${share >= 100 ? 'bg-danger' : 'bg-primary'}`} style={{ width: `${share}%` }} />
        </div>
        <p className="text-xs leading-5 text-muted">{t.usage.window(windowDays)}</p>
      </div>
      <div className="flex items-baseline justify-between gap-2 text-sm"><span>{t.usage.wikis}</span><span className="tabular-nums">{t.usage.count(usage.wikis.used, usage.wikis.max)}</span></div>
      <p className="text-xs leading-5 text-muted">{t.usage.refreshes(usage.wikiRefreshesPerWeek)}</p>
    </>}
  </section>
}
