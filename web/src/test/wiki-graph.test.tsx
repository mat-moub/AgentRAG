import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { WikiGraph } from '../features/wiki/WikiGraph'

// jsdom has no canvas.
vi.mock('react-force-graph-2d', () => ({ default: () => null }))

describe('controls laid over the graph', () => {
  const onCenterChange = vi.fn()
  let fetch: ReturnType<typeof vi.fn>
  const lastRequest = () => new URL(fetch.mock.lastCall![0], 'http://localhost').searchParams
  beforeEach(() => {
    onCenterChange.mockClear()
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    fetch = vi.fn().mockImplementation(() => Promise.resolve(new Response(JSON.stringify({
      nodes: [{ id: 'checkout', label: 'Checkout', kind: 'feature', summary: null, degree: 1 }], edges: [], truncated: false,
    }))))
    vi.stubGlobal('fetch', fetch)
  })
  const show = (center: string | null) => render(<WikiGraph wikiId={7} version={null} center={center} selected="checkout" onCenterChange={onCenterChange} onOpenPage={() => {}} />)

  it('names the page the graph is drawn around, widens and narrows it within bounds, and goes back to the whole graph', async () => {
    const user = userEvent.setup()
    show('checkout')
    expect(await screen.findByTitle('Checkout')).toHaveTextContent('Around Checkout')
    expect(lastRequest().get('depth')).toBe('2')

    const farther = screen.getByRole('button', { name: 'Show one link more around it' })
    await user.click(farther)
    await user.click(farther)
    await waitFor(() => expect(lastRequest().get('depth')).toBe('4'))
    expect(farther).toBeDisabled()

    const closer = screen.getByRole('button', { name: 'Show one link less around it' })
    for (let i = 0; i < 3; i++) await user.click(closer)
    await waitFor(() => expect(lastRequest().get('depth')).toBe('1'))
    expect(closer).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Show the whole graph' }))
    expect(onCenterChange).toHaveBeenCalledWith(null)
  })

  it('has no bar around the whole graph, and asks for the sources from the legend', async () => {
    const user = userEvent.setup()
    show(null)
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('group', { name: 'Depth' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Legend' }))
    await user.click(screen.getByRole('checkbox', { name: 'Show source documents and files' }))
    await waitFor(() => expect(lastRequest().get('includeSources')).toBe('true'))
  })
})
