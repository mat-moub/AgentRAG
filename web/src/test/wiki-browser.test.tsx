import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { WikiBrowser } from '../features/wiki/WikiBrowser'

afterEach(() => vi.unstubAllGlobals())

it('names the way each page was found', async () => {
  const hit = (slug: string, match: string) => ({ slug, title: slug, kind: 'feature', summary: '', match, excerpt: null })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(
    url.includes('search') ? [hit('Checkout', 'literal'), hit('Shipping', 'terms'), hit('Billing', 'semantic')] : [])))
  render(<WikiBrowser wikiId={1} version={null} onOpen={() => {}} />)

  await userEvent.type(screen.getByRole('textbox', { name: /search/i }), 'order total')
  await userEvent.click(screen.getByRole('button', { name: 'Search' }))

  expect((await screen.findByRole('button', { name: /Checkout/ })).textContent).toContain('Exact match')
  expect(screen.getByRole('button', { name: /Shipping/ }).textContent).toContain('Matching words')
  expect(screen.getByRole('button', { name: /Billing/ }).textContent).toContain('Semantic match')
})
