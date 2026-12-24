import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Workspace } from '../features/workspace/Workspace'
import { WikiHome } from '../features/wiki/WikiHome'
import { formatDateTime, setLocale } from '../i18n'
import type { AdminUser, AdminUserPage, AiUsagePage, Folder, Usage, Wiki } from '../api'

vi.mock('../features/wiki/WikiGraph', () => ({ WikiGraph: () => null }))

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })
const usage: Usage = {
  accountType: 'standard', plan: 'free', unlimited: false,
  ai: { budgetUsd: 5, spentUsd: 1.25, remainingUsd: 3.75, windowDays: 30, byFeature: [{ feature: 'ask', costUsd: 1.25 }] },
  wikis: { used: 2, max: 5 }, wikiRefreshesPerWeek: 1,
}
const alice: AdminUser = {
  id: 'alice', email: 'alice@example.test', displayName: null, accountType: 'standard', adminByConfiguration: false, plan: 'free',
  aiBudgetUsdOverride: null, aiBudgetUsd: 5, aiSpentUsd: 1.25, wikis: 2,
}
const users: AdminUserPage = { users: [alice], total: 1, plans: ['free', 'pro'], accountTypes: ['standard', 'test', 'admin'] }
const costs: AiUsagePage = {
  entries: [{ id: 1, userId: 'alice', email: 'alice@example.test', feature: 'wiki', model: 'gpt-6-luna', inputTokens: 12000, cachedInputTokens: 0, outputTokens: 800, costUsd: 0.0016, wikiRunId: 3, createdUtc: '2026-12-01T10:00:00Z' }],
  total: 1, totalCostUsd: 0.0016,
  byFeature: [{ key: 'wiki', inputTokens: 12000, outputTokens: 800, costUsd: 0.0016, calls: 1 }],
  byModel: [{ key: 'gpt-6-luna', inputTokens: 12000, outputTokens: 800, costUsd: 0.0016, calls: 1 }],
}

function stubApi() {
  const fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    if (url === '/api/library') return Promise.resolve(json({ folders: [], documents: [], revision: 'r1' }))
    if (url === '/api/usage') return Promise.resolve(json(usage))
    if (url.startsWith('/api/admin/users/') && init?.method === 'PATCH') return Promise.resolve(json({ ...alice, plan: 'pro', aiBudgetUsdOverride: 20, aiBudgetUsd: 20 }))
    if (url.startsWith('/api/admin/users')) return Promise.resolve(json(users))
    if (url.startsWith('/api/admin/usage')) return Promise.resolve(json(costs))
    return Promise.resolve(new Response(null, { status: 204 }))
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

describe('usage and administration', () => {
  afterEach(() => setLocale('en'))

  it('shows the AI budget and the wikis left in the options menu', async () => {
    stubApi()
    render(<Workspace onLogout={vi.fn()} accountType="standard" />)
    await userEvent.click(screen.getByRole('button', { name: 'Options' }))

    const summary = await screen.findByRole('region', { name: 'Usage' })
    expect(within(summary).getByText('$1.25 of $5.00 used')).toBeInTheDocument()
    expect(within(summary).getByRole('progressbar', { name: 'AI budget' })).toHaveAttribute('aria-valuenow', '25')
    expect(within(summary).getByText('2 of 5')).toBeInTheDocument()
    expect(within(summary).getByText('One refresh per graph and week')).toBeInTheDocument()
    // Administration is offered to admins only.
    expect(screen.queryByRole('button', { name: 'Administration' })).not.toBeInTheDocument()
  })

  it('lets an admin change an account’s plan and credit, then read the cost journal', async () => {
    const fetch = stubApi()
    const user = userEvent.setup()
    render(<Workspace onLogout={vi.fn()} accountType="admin" />)
    await user.click(screen.getByRole('button', { name: 'Options' }))
    await user.click(screen.getByRole('button', { name: 'Administration' }))

    expect(await screen.findByRole('heading', { name: 'Administration' })).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Edit alice@example.test' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit account' })
    await user.click(within(dialog).getByRole('combobox', { name: 'Plan' }))
    await user.click(screen.getByRole('option', { name: 'pro' }))
    await user.type(within(dialog).getByLabelText('AI credit in US dollars'), '20')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const patch = fetch.mock.calls.find(([, init]) => init?.method === 'PATCH')
    expect(patch?.[0]).toBe('/api/admin/users/alice')
    expect(JSON.parse(patch?.[1].body)).toEqual({ plan: 'pro', setAiBudget: true, aiBudgetUsd: 20 })
    expect(screen.getByRole('cell', { name: 'pro' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Show the AI costs of alice@example.test' }))
    // The total, then the same figure by feature and by model.
    expect(await screen.findAllByText('$0.0016 over 1 call')).toHaveLength(3)
    expect(fetch.mock.calls.some(([url]) => url === '/api/admin/usage?userId=alice&page=1')).toBe(true)
    expect(screen.getByRole('cell', { name: 'gpt-6-luna' })).toBeInTheDocument()
  })

  it('refuses an invalid credit without calling the server', async () => {
    const fetch = stubApi()
    const user = userEvent.setup()
    render(<Workspace onLogout={vi.fn()} accountType="admin" />)
    await user.click(screen.getByRole('button', { name: 'Options' }))
    await user.click(screen.getByRole('button', { name: 'Administration' }))
    await user.click(await screen.findByRole('button', { name: 'Edit alice@example.test' }))
    await user.type(screen.getByLabelText('AI credit in US dollars'), '-3')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Enter an amount between 0 and 100,000.')
    expect(fetch.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false)
  })
})

describe('wiki refresh quota', () => {
  const folder: Folder = { id: 2, name: 'Orders', parentId: null, path: 'Orders', role: 'owner', shareRootId: 2, shareRootName: 'Orders', canWrite: true, canEdit: true, canManage: true, documentCount: 3, folderCount: 0 }
  const built: Wiki = { id: 7, folderId: 2, folder: 'Orders', language: 'auto', guidelines: null, pages: 4, canRefresh: true, canDelete: true, lastRun: null, refreshedUtc: '2026-12-01T10:00:00Z' }

  function stubWiki(wiki: Wiki, refresh?: Response) {
    const fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url === '/api/wikis') return Promise.resolve(json([wiki]))
      if (url.endsWith('/status')) return Promise.resolve(json({ pages: 4, stalePages: 0, sources: 3, pendingSources: 1, excludedSources: 0 }))
      if (url.endsWith('/runs') && init?.method === 'POST' && refresh) return Promise.resolve(refresh)
      if (url.includes('/pages/')) return Promise.resolve(json({ wikiId: 7, slug: 'index', title: 'Orders', kind: 'overview', aliases: [], summary: 'Home.', content: 'Welcome.', stale: false, updatedUtc: '2026-12-01T10:00:00Z', links: [], backlinks: [], sources: [] }))
      if (url.includes('/pages') || url.endsWith('/runs')) return Promise.resolve(json([]))
      return Promise.resolve(new Response(null, { status: 204 }))
    })
    vi.stubGlobal('fetch', fetch)
  }

  it('disables the refresh until the plan allows the next one', async () => {
    stubWiki({ ...built, nextRefreshUtc: '2026-12-08T10:00:00Z' })
    render(<WikiHome folder={folder} onOpenDocument={() => true} />)

    const refresh = await screen.findByRole('button', { name: 'Refresh graph' })
    expect(refresh).toBeDisabled()
    expect(refresh).toHaveAccessibleDescription(`Your plan allows the next refresh on ${formatDateTime('2026-12-08T10:00:00Z')}.`)
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.getByRole('button', { name: 'Rebuild' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Check links' })).toBeEnabled()
  })

  it('tells when the next refresh is possible when the server refuses one', async () => {
    stubWiki(built, json({ status: 429, detail: 'Already refreshed.', code: 'wiki_refresh_limit', retryAfterUtc: '2026-12-08T10:00:00Z' }, 429))
    render(<WikiHome folder={folder} onOpenDocument={() => true} />)

    await userEvent.click(await screen.findByRole('button', { name: 'Refresh graph' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(`Your plan allows the next refresh on ${formatDateTime('2026-12-08T10:00:00Z')}.`)
  })
})
