import { useEffect, useId, useState } from 'react'
import type { FormEvent } from 'react'
import { PencilSimpleIcon, ReceiptIcon } from '@phosphor-icons/react'
import * as api from '../../api'
import { Button, Dialog, DialogFooter, Field, IconButton, Notice, Select } from '../../components/ui'
import { eurosToUsd, formatDateTime, formatEuros, formatNumber, usdToEuros, useI18n } from '../../i18n'

const pages = (total: number) => Math.max(1, Math.ceil(total / api.adminPageSize))

function Pager({ page, total, onPage }: { page: number; total: number; onPage: (page: number) => void }) {
  const { t } = useI18n()
  if (total <= api.adminPageSize) return null
  return <div className="flex items-center gap-2 text-sm">
    <Button variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>{t.admin.previous}</Button>
    <span className="text-muted">{t.admin.page(page, pages(total))}</span>
    <Button variant="secondary" disabled={page >= pages(total)} onClick={() => onPage(page + 1)}>{t.admin.next}</Button>
  </div>
}

/** Changes an account's type, plan and AI credit. */
function EditAccount({ user, plans, accountTypes, onSaved, onClose }: {
  user: api.AdminUser; plans: string[]; accountTypes: api.AccountType[]; onSaved: (user: api.AdminUser) => void; onClose: () => void
}) {
  const { t } = useI18n()
  const typeId = useId()
  const planId = useId()
  const [accountType, setAccountType] = useState(user.accountType)
  const [plan, setPlan] = useState(user.plan)
  const [credit, setCredit] = useState(user.aiBudgetUsdOverride === null ? '' : String(Math.round(usdToEuros(user.aiBudgetUsdOverride) * 100) / 100))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(event: FormEvent) {
    event.preventDefault()
    const amount = credit.trim() === '' ? null : eurosToUsd(Number(credit.replace(',', '.')))
    if (amount !== null && (!Number.isFinite(amount) || amount < 0 || amount > 100_000)) { setError(t.admin.creditInvalid); return }
    setBusy(true); setError('')
    try {
      onSaved(await api.updateAdminUser(user.id, {
        accountType: accountType === user.accountType ? undefined : accountType,
        plan: plan === user.plan ? undefined : plan,
        setAiBudget: amount !== user.aiBudgetUsdOverride, aiBudgetUsd: amount,
      }))
    } catch (e) { setError(api.errorMessage(e)) } finally { setBusy(false) }
  }

  return <Dialog title={t.admin.editTitle} description={user.email ?? user.id} onClose={onClose}>
    <form className="space-y-5" onSubmit={event => void save(event)}>
      <div className="space-y-2"><label htmlFor={typeId} className="block text-sm font-medium">{t.admin.accountType}</label>
        <Select id={typeId} label={t.admin.accountType} value={accountType} onValueChange={value => setAccountType(value as api.AccountType)}
          options={accountTypes.map(type => ({ value: type, label: t.usage.accountTypes[type] ?? type }))} />
        {user.adminByConfiguration && <p className="text-xs leading-5 text-muted">{t.admin.configuredAdmin}</p>}</div>
      <div className="space-y-2"><label htmlFor={planId} className="block text-sm font-medium">{t.admin.plan}</label>
        <Select id={planId} label={t.admin.plan} value={plan} onValueChange={setPlan} options={plans.map(name => ({ value: name, label: name }))} /></div>
      <Field label={t.admin.credit} hint={t.admin.creditHint} inputMode="decimal" value={credit} onChange={event => setCredit(event.target.value)} />
      {error && <Notice>{error}</Notice>}
      <DialogFooter>
        <Button variant="secondary" onClick={onClose}>{t.common.cancel}</Button>
        <Button type="submit" busy={busy}>{t.admin.save}</Button>
      </DialogFooter>
    </form>
  </Dialog>
}

function Accounts({ onShowCosts }: { onShowCosts: (user: api.AdminUser) => void }) {
  const { t } = useI18n()
  const [search, setSearch] = useState('')
  const [submitted, setSubmitted] = useState('')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<api.AdminUserPage | null>(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<api.AdminUser | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    api.listAdminUsers(submitted, page, controller.signal)
      .then(next => { setResult(next); setError('') })
      .catch(e => { if (!controller.signal.aborted) setError(api.errorMessage(e)) })
    return () => controller.abort()
  }, [submitted, page])

  function saved(user: api.AdminUser) {
    setResult(current => current && { ...current, users: current.users.map(u => u.id === user.id ? user : u) })
    setEditing(null)
  }

  return <section className="space-y-4" aria-label={t.admin.users}>
    <form role="search" className="flex max-w-xl items-end gap-2" onSubmit={event => { event.preventDefault(); setPage(1); setSubmitted(search.trim()) }}>
      <div className="flex-1"><Field label={t.admin.search} type="search" value={search} onChange={event => setSearch(event.target.value)} /></div>
      <Button type="submit" variant="secondary">{t.common.search}</Button>
    </form>
    {error && <Notice>{error}</Notice>}
    {result && (result.users.length === 0 ? <p role="status" className="text-sm text-muted">{t.admin.noUsers}</p> : <div className="overflow-x-auto">
      <table className="w-full min-w-[44rem] text-left text-sm">
        <thead className="border-b border-line text-xs text-muted"><tr>
          <th scope="col" className="py-2 pr-3 font-medium">{t.admin.email}</th>
          <th scope="col" className="py-2 pr-3 font-medium">{t.admin.accountType}</th>
          <th scope="col" className="py-2 pr-3 font-medium">{t.admin.plan}</th>
          <th scope="col" className="py-2 pr-3 text-right font-medium">{t.admin.spent}</th>
          <th scope="col" className="py-2 pr-3 text-right font-medium">{t.admin.budget}</th>
          <th scope="col" className="py-2 pr-3 text-right font-medium">{t.admin.wikis}</th>
          <th scope="col" className="py-2"><span className="sr-only">{t.admin.edit('')}</span></th>
        </tr></thead>
        <tbody>{result.users.map(user => {
          const who = user.email ?? user.id
          return <tr key={user.id} className="border-b border-line/70">
            <td className="max-w-64 truncate py-2 pr-3">{who}{user.displayName && <span className="block truncate text-xs text-muted">{user.displayName}</span>}</td>
            <td className="py-2 pr-3">{t.usage.accountTypes[user.accountType] ?? user.accountType}</td>
            <td className="py-2 pr-3">{user.plan}</td>
            <td className="py-2 pr-3 text-right tabular-nums">{formatEuros(user.aiSpentUsd)}</td>
            <td className="py-2 pr-3 text-right tabular-nums">{formatEuros(user.aiBudgetUsd)}{user.aiBudgetUsdOverride !== null && <span className="block text-xs text-muted">{t.admin.custom}</span>}</td>
            <td className="py-2 pr-3 text-right tabular-nums">{user.wikis}</td>
            <td className="py-2 text-right whitespace-nowrap">
              <IconButton label={t.admin.showCosts(who)} onClick={() => onShowCosts(user)}><ReceiptIcon size={19} /></IconButton>
              <IconButton label={t.admin.edit(who)} aria-haspopup="dialog" onClick={() => setEditing(user)}><PencilSimpleIcon size={19} /></IconButton>
            </td>
          </tr>
        })}</tbody>
      </table>
    </div>)}
    {result && <Pager page={page} total={result.total} onPage={setPage} />}
    {editing && result && <EditAccount user={editing} plans={result.plans} accountTypes={result.accountTypes} onSaved={saved} onClose={() => setEditing(null)} />}
  </section>
}

function Totals({ title, totals, label }: { title: string; totals: api.AiUsageTotal[]; label: (key: string) => string }) {
  const { t } = useI18n()
  return <div className="min-w-0 flex-1 rounded-panel border border-line p-4">
    <h3 className="mb-2 text-xs font-medium text-muted">{title}</h3>
    <ul className="space-y-1 text-sm">{totals.map(total => <li key={total.key} className="flex justify-between gap-3">
      <span className="truncate">{label(total.key)}</span><span className="tabular-nums">{t.admin.total(formatEuros(total.costUsd), total.calls)}</span>
    </li>)}</ul>
  </div>
}

function Costs({ user, onAllUsers }: { user: api.AdminUser | null; onAllUsers: () => void }) {
  const { t } = useI18n()
  const featureId = useId()
  const [feature, setFeature] = useState<api.AiFeature | ''>('')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<api.AiUsagePage | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    api.listAiUsage({ userId: user?.id, feature: feature || undefined, page }, controller.signal)
      .then(next => { setResult(next); setError('') })
      .catch(e => { if (!controller.signal.aborted) setError(api.errorMessage(e)) })
    return () => controller.abort()
  }, [user, feature, page])

  const featureLabel = (key: string) => t.usage.features[key] ?? key
  return <section className="space-y-4" aria-label={t.admin.costs}>
    <div className="flex flex-wrap items-end gap-3">
      <div className="w-56 space-y-2"><label htmlFor={featureId} className="block text-sm font-medium">{t.admin.feature}</label>
        <Select id={featureId} label={t.admin.feature} value={feature} onValueChange={value => { setPage(1); setFeature(value as api.AiFeature | '') }}
          options={[{ value: '', label: t.admin.allFeatures }, ...['ask', 'wiki', 'ocr', 'benchmark', 'indexing', 'search'].map(key => ({ value: key, label: featureLabel(key) }))]} /></div>
      {user && <p className="flex min-h-11 items-center gap-2 text-sm"><span>{user.email ?? user.id}</span>
        <Button variant="ghost" onClick={onAllUsers}>{t.admin.allUsers}</Button></p>}
    </div>
    {error && <Notice>{error}</Notice>}
    {result && <>
      <p className="font-display text-2xl">{t.admin.total(formatEuros(result.totalCostUsd), result.total)}</p>
      {result.total > 0 && <div className="flex flex-col gap-3 sm:flex-row">
        <Totals title={t.admin.byFeature} totals={result.byFeature} label={featureLabel} />
        <Totals title={t.admin.byModel} totals={result.byModel} label={key => key} />
      </div>}
      {result.entries.length === 0 ? <p role="status" className="text-sm text-muted">{t.admin.noEntries}</p> : <div className="overflow-x-auto">
        <table className="w-full min-w-[44rem] text-left text-sm">
          <thead className="border-b border-line text-xs text-muted"><tr>
            <th scope="col" className="py-2 pr-3 font-medium">{t.admin.date}</th>
            <th scope="col" className="py-2 pr-3 font-medium">{t.admin.user}</th>
            <th scope="col" className="py-2 pr-3 font-medium">{t.admin.feature}</th>
            <th scope="col" className="py-2 pr-3 font-medium">{t.admin.model}</th>
            <th scope="col" className="py-2 pr-3 text-right font-medium">{t.admin.tokens}</th>
            <th scope="col" className="py-2 text-right font-medium">{t.admin.cost}</th>
          </tr></thead>
          <tbody>{result.entries.map(entry => <tr key={entry.id} className="border-b border-line/70">
            <td className="py-2 pr-3 whitespace-nowrap">{formatDateTime(entry.createdUtc)}</td>
            <td className="max-w-56 truncate py-2 pr-3">{entry.email ?? entry.userId ?? t.admin.nobody}</td>
            <td className="py-2 pr-3">{featureLabel(entry.feature)}</td>
            <td className="py-2 pr-3">{entry.model}</td>
            <td className="py-2 pr-3 text-right tabular-nums">{formatNumber(entry.inputTokens)} / {formatNumber(entry.outputTokens)}</td>
            <td className="py-2 text-right tabular-nums">{formatEuros(entry.costUsd)}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      <Pager page={page} total={result.total} onPage={setPage} />
    </>}
  </section>
}

/** For admins: the accounts with their plan and AI credit, and the journal of AI costs. */
export function AdminPanel() {
  const { t } = useI18n()
  const [section, setSection] = useState<'users' | 'costs'>('users')
  const [costsOf, setCostsOf] = useState<api.AdminUser | null>(null)
  return <div className="min-h-0 flex-1 animate-enter overflow-y-auto">
    <div className="mx-auto w-full max-w-6xl space-y-6 px-5 py-6 sm:px-10">
      <h2 className="font-display text-3xl leading-tight">{t.admin.title}</h2>
      <nav aria-label={t.admin.sections} className="flex gap-2">
        <Button variant={section === 'users' ? 'primary' : 'ghost'} aria-pressed={section === 'users'} onClick={() => setSection('users')}>{t.admin.users}</Button>
        <Button variant={section === 'costs' ? 'primary' : 'ghost'} aria-pressed={section === 'costs'} onClick={() => setSection('costs')}>{t.admin.costs}</Button>
      </nav>
      {section === 'users'
        ? <Accounts onShowCosts={user => { setCostsOf(user); setSection('costs') }} />
        : <Costs user={costsOf} onAllUsers={() => setCostsOf(null)} />}
    </div>
  </div>
}
