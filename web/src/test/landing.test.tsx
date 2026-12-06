import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { publicPageUrl } from '../api'
import { Login } from '../features/auth/Login'
import { samplePassages } from '../features/auth/samplePassages'
import { sampleWiki } from '../features/auth/sampleWiki'
import { en } from '../i18n/en'
import { es } from '../i18n/es'
import { fr } from '../i18n/fr'

describe('Landing page', () => {
  it('keeps the sign-in form first, then tells what, how, for whom and why, in English', () => {
    render(<Login onDone={vi.fn()} />)

    // The sign-in form stays where it was, above the marketing sections.
    expect(screen.getByRole('heading', { level: 1, name: /The right answer\.\s*With its source\./ })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    expect(screen.getByLabelText('Email address')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()

    // What (the hero, then the searches), how (the four steps), for whom (the cases), why (the comparison).
    const titles = screen.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent)
    expect(titles.slice(-4)).toEqual([
      'From the big picture down to the exact line.', 'From a file to an answer you can trust, in four steps.',
      'One library, every way of asking.', 'Every way of searching, in one tool.',
    ])
    expect(screen.queryByText(/benchmark/i)).not.toBeInTheDocument()
    expect(document.querySelectorAll('.reveal:not(.reveal-in)')).toHaveLength(0)
    // The hero tells its story in its last pose when it cannot animate (reduced motion here), and offers no pause.
    expect(screen.getByRole('img', { name: /a document is added to Terrier Hub/ })).toHaveTextContent('How many days a week can I work from home?')
    expect(screen.queryByRole('button', { name: 'Pause the animation' })).not.toBeInTheDocument()
    // Get started leads to the public guide that explains how to connect an AI assistant through MCP.
    const getStarted = screen.getByRole('link', { name: /^Get started\s*\(opens in a new tab\)$/ })
    expect(getStarted).toHaveAttribute('href', publicPageUrl('/connect'))
    expect(getStarted).toHaveAttribute('rel', 'noopener noreferrer')
    // The hero call to action and the footer link share the wording and lead to the same guide.
    const connectLinks = screen.getAllByRole('link', { name: /^Connect your AI assistant\s*\(opens in a new tab\)$/ })
    expect(connectLinks).toHaveLength(2)
    for (const link of connectLinks) expect(link).toHaveAttribute('href', publicPageUrl('/connect'))
  })

  it('walks through the four steps on the example, each showing its own components', async () => {
    render(<Login onDone={vi.fn()} />)

    const steps = within(screen.getByRole('list', { name: 'The four steps' })).getAllByRole('button')
    expect(steps).toHaveLength(4)
    expect(steps[0]).toHaveAttribute('aria-current', 'step')

    // 1. The three documents and the repository arrive in the library.
    let stage = screen.getByRole('region', { name: 'Add your sources' })
    for (const name of ['Employee handbook.pdf', 'Data protection policy.md', 'API guide.md', 'hr-portal']) expect(within(stage).getByText(name)).toBeInTheDocument()

    // 2. The handbook is cut into passages, the code into overlapping line ranges.
    await userEvent.click(steps[1])
    expect(steps[1]).toHaveAttribute('aria-current', 'step')
    expect(steps[0]).not.toHaveAttribute('aria-current')
    stage = screen.getByRole('region', { name: 'Cut into short passages' })
    expect(within(stage).getByText(en.landing.sample.passages[0][0])).toBeInTheDocument()
    expect(within(stage).getByText('Lines 40–44')).toBeInTheDocument()
    expect(within(stage).getByText('Lines 44–48')).toBeInTheDocument()

    // 3. The real indexing card, paused mid-run since it cannot animate here, and the passages on the map.
    await userEvent.click(steps[2])
    stage = screen.getByRole('region', { name: 'Index words and meaning' })
    expect(within(stage).getByText('Indexing in progress')).toBeInTheDocument()
    expect(within(stage).getByText('364 / 1816 passages prepared')).toBeInTheDocument()
    expect(within(stage).getByRole('progressbar', { name: 'Document indexing progress' })).toHaveAttribute('value', '22')

    // 4. The wiki around remote work, from the handbook rules to the code that applies them.
    await userEvent.click(steps[3])
    stage = screen.getByRole('region', { name: 'Write the wiki' })
    expect(within(stage).getByRole('img', { name: /^Example wiki around the Remote work page: 19 pages, .* joined by \d+ implementation links\.$/ })).toBeInTheDocument()
    expect(within(stage).getByText('RemoteWorkPolicy.ts')).toBeInTheDocument()
    // Its legend waits behind the Legend button in the corner of the drawing.
    expect(within(stage).getByRole('button', { name: 'Legend' })).toBeInTheDocument()
    expect(within(stage).getByRole('region', { name: 'Legend' })).toHaveTextContent('The code implements the rule')
  })

  it('gives each audience a practical case of the example, one reader at a time, with its question, answer and sources', async () => {
    render(<Login onDone={vi.fn()} />)

    const readers = within(screen.getByRole('tablist', { name: 'Choose a reader' })).getAllByRole('tab')
    expect(readers.map(tab => tab.getAttribute('aria-label'))).toEqual(['Product owners', 'Developers', 'Support teams', 'Legal and business teams'])
    expect(readers[0]).toHaveAttribute('aria-selected', 'true')
    let panel = screen.getByRole('tabpanel', { name: 'Product owners' })
    expect(within(panel).getByText('Draft a story for booking a remote day from the calendar.')).toBeInTheDocument()
    expect(within(panel).getByRole('list', { name: 'Sources' })).toHaveTextContent('Wiki · Remote work')

    // A tap on a reader brings their case to the front; the arrow keys go from one reader to the next, round.
    await userEvent.click(readers[2])
    expect(readers[2]).toHaveAttribute('aria-selected', 'true')
    expect(readers[0]).toHaveAttribute('aria-selected', 'false')
    panel = screen.getByRole('tabpanel', { name: 'Support teams' })
    expect(within(within(panel).getByRole('list', { name: 'Sources' })).getAllByRole('listitem').map(item => item.textContent))
      .toEqual(['API guide · passage 3', 'RateLimiter.ts'])
    await userEvent.keyboard('{ArrowLeft}')
    expect(readers[1]).toHaveFocus()
    expect(within(screen.getByRole('tabpanel', { name: 'Developers' })).getByText('RemoteWorkPolicy.ts:40')).toBeInTheDocument()
    await userEvent.keyboard('{End}')
    expect(screen.getByRole('tabpanel', { name: 'Legal and business teams' })).toBeInTheDocument()
    await userEvent.keyboard('{ArrowRight}')
    expect(readers[0]).toHaveAttribute('aria-selected', 'true')
    // There is no play or stop button: picking a reader stops the showcase for good.
    expect(screen.queryByRole('button', { name: /play|stop/i })).not.toBeInTheDocument()
  })

  it('gives the MCP address to paste into an AI assistant, copied in one click', async () => {
    const user = userEvent.setup()
    render(<Login onDone={vi.fn()} />)

    const address = screen.getByRole('textbox', { name: 'MCP server address' }) as HTMLInputElement
    expect(address).toHaveAttribute('readonly')
    expect(address.value).toMatch(/^https?:\/\/.+\/mcp$/)
    const write = vi.spyOn(navigator.clipboard, 'writeText')
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(write).toHaveBeenCalledWith(address.value)
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
    expect(screen.getAllByRole('status').some(status => status.textContent === 'Copied')).toBe(true)
  })

  it('compares the features of each way of searching: Terrier Hub ticks every line, the others do not', () => {
    render(<Login onDone={vi.fn()} />)

    const table = screen.getByRole('table', { name: 'Features of four ways of searching your documents, compared' })
    const headers = within(table).getAllByRole('columnheader').map(header => header.textContent)
    expect(headers[1]).toMatch(/^Terrier Hub/)
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(6)
    const columns = rows.map(row => within(row).getAllByRole('cell').map(cell => cell.textContent))
    expect(columns.every(cells => cells[0] === 'Yes')).toBe(true)
    for (let column = 1; column < 4; column++) expect(columns.some(cells => cells[column] !== 'Yes')).toBe(true)
  })

  it('on a phone, shows each step’s stage under it and the comparison details on demand', async () => {
    // A narrow screen: no media query matches.
    vi.mocked(window.matchMedia).mockImplementation(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList)
    render(<Login onDone={vi.fn()} />)

    const steps = [...screen.getByRole('list', { name: 'The four steps' }).children] as HTMLElement[]
    expect(within(steps[0]).getByRole('region', { name: 'Add your sources' })).toBeInTheDocument()
    await userEvent.click(within(steps[1]).getByRole('button', { name: /Cut into short passages/ }))
    expect(within(steps[1]).getByRole('region', { name: 'Cut into short passages' })).toBeInTheDocument()
    expect(within(steps[0]).queryByRole('region')).not.toBeInTheDocument()

    // The comparison keeps its titles; a tap shows the example of a line or what a column does.
    const table = screen.getByRole('table', { name: 'Features of four ways of searching your documents, compared' })
    const feature = en.landing.why.features[0]
    const line = within(table).getByRole('button', { name: feature.title })
    expect(within(table).getByText(feature.example)).not.toBeVisible()
    await userEvent.click(line)
    expect(line).toHaveAttribute('aria-expanded', 'true')
    expect(within(table).getByText(feature.example)).toBeVisible()
    const column = within(table).getByRole('button', { name: en.landing.approaches[1].name })
    expect(within(table).getByText(en.landing.approaches[1].how)).not.toBeVisible()
    await userEvent.click(column)
    expect(within(table).getByText(en.landing.approaches[1].how)).toBeVisible()
  })

  it('scores the sample passages like Explore: deterministic, exact when the text holds the words', () => {
    const texts = en.landing.sample
    const scored = samplePassages(texts, 'personal data')

    expect(samplePassages(texts, 'personal data')).toEqual(scored)
    expect(scored).toHaveLength(72)
    expect(scored.every(passage => passage.score! >= 0 && passage.score! <= 1)).toBe(true)
    expect(scored.every(passage => passage.exact === passage.content.toLowerCase().includes('personal data'))).toBe(true)
    // Closer in meaning ranks higher: on average, passages holding the words score above the others.
    const mean = (list: typeof scored) => list.reduce((sum, passage) => sum + passage.score!, 0) / list.length
    expect(mean(scored.filter(passage => passage.exact))).toBeGreaterThan(mean(scored.filter(passage => !passage.exact)))
    expect(samplePassages(texts, '').every(passage => passage.score === null && !passage.exact)).toBe(true)
    // Every suggestion finds its words, in every language.
    for (const sample of [en.landing.sample, fr.landing.sample, es.landing.sample])
      for (const query of sample.suggestions) expect(samplePassages(sample, query).some(passage => passage.exact)).toBe(true)
  })

  it('draws one connected example wiki, dense enough to read as a real one, where every rule has its code', () => {
    const wiki = sampleWiki('en')
    const ids = new Set(wiki.nodes.map(node => node.id))
    const kindOf = new Map(wiki.nodes.map(node => [node.id, node.kind]))

    expect(wiki.nodes).toHaveLength(101)
    expect(wiki.edges).toHaveLength(280)
    expect(ids.size).toBe(wiki.nodes.length)
    expect(wiki.edges.every(edge => ids.has(edge.source) && ids.has(edge.target) && edge.source !== edge.target)).toBe(true)
    expect(new Set(wiki.edges.map(edge => `${edge.source}>${edge.target}>${edge.kind}`)).size).toBe(wiki.edges.length)
    // Every kind of page and of link is drawn.
    expect(new Set(wiki.nodes.map(node => node.kind))).toEqual(new Set(['feature', 'rule', 'concept', 'module', 'component', 'data-entity', 'api']))
    expect(new Set(wiki.edges.map(edge => edge.kind))).toEqual(new Set(['implements', 'part-of', 'depends-on', 'related', 'mentions']))
    // Implementation links always go from the code to the documentation, and every rule is applied by some code.
    const implementations = wiki.edges.filter(edge => edge.kind === 'implements')
    expect(implementations.every(edge => ['component', 'api'].includes(kindOf.get(edge.source)!) && ['feature', 'rule'].includes(kindOf.get(edge.target)!))).toBe(true)
    const implemented = new Set(implementations.map(edge => edge.target))
    expect(wiki.nodes.filter(node => node.kind === 'rule' && !implemented.has(node.id))).toEqual([])
    // One wiki, not islands: every page is reached from the hero’s subject.
    const reached = new Set(['remote-work'])
    for (let grown = true; grown;) {
      grown = false
      for (const edge of wiki.edges) for (const [from, to] of [[edge.source, edge.target], [edge.target, edge.source]])
        if (reached.has(from) && !reached.has(to)) { reached.add(to); grown = true }
    }
    expect(reached.size).toBe(wiki.nodes.length)
  })

  it('writes the documentation pages of the example wiki in the visitor’s language, and keeps the names of the code', () => {
    const label = (locale: 'en' | 'fr' | 'es', id: string) => sampleWiki(locale).nodes.find(node => node.id === id)!.label

    expect([label('en', 'remote-work'), label('fr', 'remote-work'), label('es', 'remote-work')]).toEqual(['Remote work', 'Télétravail', 'Teletrabajo'])
    expect(label('fr', 'remote-work-policy')).toBe('RemoteWorkPolicy.ts')
    expect(sampleWiki('fr').edges).toBe(sampleWiki('fr').edges)
  })
})
