import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { WikiHome } from '../features/wiki/WikiHome'
import type { Folder, Wiki, WikiLink, WikiPageDetail } from '../api'

// jsdom has no canvas: the graph is replaced by what it is given and two of its nodes.
vi.mock('../features/wiki/WikiGraph', () => ({
  WikiGraph: ({ selected, center, onOpenPage, onCenterChange }: { selected: string | null; center: string | null; onOpenPage: (slug: string) => void; onCenterChange: (slug: string | null) => void }) =>
    <div data-testid="graph" data-selected={selected} data-center={center ?? ''}>
      <button type="button" onClick={() => onOpenPage('checkout')}>node checkout</button>
      <button type="button" onClick={() => onCenterChange(null)}>whole graph</button>
    </div>,
}))

const folder: Folder = { id: 2, name: 'Orders', parentId: null, path: 'Orders', role: 'owner', shareRootId: 2, shareRootName: 'Orders', canWrite: true, canEdit: true, canManage: true, documentCount: 3, folderCount: 0 }
const wiki: Wiki = { id: 7, folderId: 2, folder: 'Orders', language: 'auto', guidelines: null, pages: 3, canRefresh: true, canDelete: true, lastRun: null, refreshedUtc: '2026-12-01T10:08:00Z' }
const link = (values: Partial<WikiLink>): WikiLink => ({ slug: 'order-service', title: 'OrderService', kind: 'component', link: 'implements', note: null, evidence: null, origin: 'model', ...values })
const page = (values: Partial<WikiPageDetail>): WikiPageDetail => ({
  wikiId: 7, slug: 'index', title: 'Orders', kind: 'overview', aliases: [], summary: 'How orders work.', content: 'Starts with [[checkout|Checkout]], once [[old-page|Old page]].',
  stale: false, updatedUtc: '2026-12-01T10:08:00Z', links: [], backlinks: [], sources: [], ...values,
})
const pages: Record<string, WikiPageDetail> = {
  index: page({}),
  checkout: page({
    slug: 'checkout', title: 'Checkout', kind: 'feature', summary: 'Pays an order.', content: '- An order is paid once.',
    links: [link({ slug: 'payments', title: 'Payments', kind: 'external', link: 'uses', note: 'Charges the card.', evidence: '[Order spec · p.2](doc:12#p2)' })],
    backlinks: [link({ evidence: '[src/OrderService.cs:5](repo:3/src/OrderService.cs#L5)', origin: 'code' })],
  }),
}
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })

describe('graph of a folder', () => {
  let fetch: ReturnType<typeof vi.fn>
  beforeEach(() => {
    fetch = vi.fn().mockImplementation((url: string) => {
      if (url === '/api/wikis') return Promise.resolve(json([wiki]))
      if (url.endsWith('/status')) return Promise.resolve(json({ pages: 3, stalePages: 0, sources: 2, pendingSources: 0, excludedSources: 0 }))
      if (url.endsWith('/pages')) return Promise.resolve(json(Object.values(pages)))
      if (url.startsWith('/api/wikis/files')) return Promise.resolve(json({ documentId: 34 }))
      const slug = /\/pages\/(.+)$/.exec(url)?.[1]
      return Promise.resolve(slug && pages[slug] ? json(pages[slug]) : json({ status: 404 }, 404))
    })
    vi.stubGlobal('fetch', fetch)
  })
  const open = async (onOpenDocument = vi.fn(() => true)) => {
    render(<WikiHome folder={folder} onOpenDocument={onOpenDocument} />)
    await screen.findByRole('heading', { name: 'Orders' })
    return { user: userEvent.setup(), card: screen.getByRole('region', { name: 'Selected page' }), graph: await screen.findByTestId('graph'), onOpenDocument }
  }

  it('opens on the entry document beside the whole graph, and offers it as a file', async () => {
    const { card, graph } = await open()

    expect(screen.getByRole('button', { name: 'Graph', pressed: true })).toBeInTheDocument()
    expect(graph).toHaveAttribute('data-selected', 'index')
    expect(graph).toHaveAttribute('data-center', '')
    expect(within(card).getByRole('link', { name: 'Download AGENTS.md' })).toHaveAttribute('href', '/api/wikis/7/AGENTS.md')
    expect(within(card).queryByRole('button', { name: 'Show only its surroundings' })).not.toBeInTheDocument()
  })

  it('shows the card of the clicked node without redrawing the graph around it, and goes back to the entry document', async () => {
    const { user, card, graph } = await open()

    await user.click(screen.getByRole('button', { name: 'node checkout' }))
    expect(await within(card).findByRole('heading', { name: 'Checkout' })).toBeInTheDocument()
    expect(graph).toHaveAttribute('data-selected', 'checkout')
    expect(graph).toHaveAttribute('data-center', '')
    expect(within(card).queryByRole('link', { name: 'Download AGENTS.md' })).not.toBeInTheDocument()

    await user.click(within(card).getByRole('button', { name: 'Show only its surroundings', pressed: false }))
    expect(graph).toHaveAttribute('data-center', 'checkout')
    await user.click(within(card).getByRole('button', { name: 'Show only its surroundings', pressed: true }))
    expect(graph).toHaveAttribute('data-center', '')
    await user.click(within(card).getByRole('button', { name: 'Entry document' }))
    expect(await within(card).findByRole('heading', { name: 'Orders' })).toBeInTheDocument()
  })

  it('says what each link means and opens what shows it, marking the links read in the code', async () => {
    const { user, card, onOpenDocument } = await open()
    await user.click(within(card).getByRole('link', { name: 'Checkout' }))

    const uses = await within(card).findByRole('region', { name: 'Links' })
    expect(uses).toHaveTextContent('Charges the card.')
    expect(uses).not.toHaveTextContent('Shown by the code')
    await user.click(within(uses).getByRole('link', { name: 'Order spec · p.2' }))
    expect(onOpenDocument).toHaveBeenLastCalledWith(12)

    const implementation = within(card).getByRole('region', { name: 'Implementation' })
    expect(implementation).toHaveTextContent('Shown by the code')
    await user.click(within(implementation).getByRole('link', { name: 'src/OrderService.cs:5' }))
    await waitFor(() => expect(onOpenDocument).toHaveBeenLastCalledWith(34))
  })

  it('lists every page with a search, and opens the chosen one in the graph', async () => {
    const { user } = await open()

    await user.click(screen.getByRole('button', { name: 'Pages', pressed: false }))
    expect(screen.getByRole('search')).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: /Checkout/ }))
    expect(await screen.findByRole('heading', { name: 'Checkout' })).toBeInTheDocument()
    expect(screen.getByTestId('graph')).toHaveAttribute('data-selected', 'checkout')
  })

  it('keeps the rarer runs in a menu and asks before a rebuild', async () => {
    const { user } = await open()
    expect(screen.queryByRole('button', { name: 'Rebuild' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('button', { name: 'Rebuild' }))
    expect(screen.getByRole('dialog', { name: 'Rebuild the whole graph?' })).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalledWith('/api/wikis/7/runs', expect.objectContaining({ method: 'POST' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    await user.click(screen.getByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('button', { name: 'Check links' }))
    expect(fetch).toHaveBeenCalledWith('/api/wikis/7/runs', expect.objectContaining({ method: 'POST', body: JSON.stringify({ mode: 'lint' }) }))
  })

  it('tells only what needs attention beside the number of pages', async () => {
    await open()
    expect(screen.getByText(/^3 pages · Refreshed/)).not.toHaveTextContent(/stale|pending|excluded/)
  })

  it('keeps the way back to the entry document when a page is gone', async () => {
    const { user, card } = await open()

    await user.click(within(card).getByRole('link', { name: 'Old page' }))
    expect(await within(card).findByRole('alert')).toHaveTextContent('This page does not exist')
    expect(within(card).getByRole('button', { name: 'Entry document' })).toBeInTheDocument()
  })
})
