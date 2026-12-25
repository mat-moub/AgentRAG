import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BenchmarkAnswer, BenchmarkEstimate, BenchmarkLive, BenchmarkQuestion, BenchmarkRun, BenchmarkSummary, Doc, MeasuredQuestion, Wiki } from '../api'
import { formatChange, formatFacts, formatGap, formatMeasure, gainScale, gains } from '../features/wiki/benchmark/benchmarkMeasures'
import { WikiBenchmark } from '../features/wiki/benchmark/WikiBenchmark'

const wiki: Wiki = { id: 7, folderId: 2, folder: 'Orders', language: 'auto', guidelines: null, pages: 3, canRefresh: true, canDelete: true, lastRun: null, refreshedUtc: '2026-12-01T10:08:00Z' }
const documents: Doc[] = [{ id: 12, title: 'Order spec', createdUtc: '2026-12-01T10:00:00Z', chunks: 2 }]
const question = (id: number, values: Partial<BenchmarkQuestion> = {}): BenchmarkQuestion =>
  ({ id, text: `Question ${id}?`, expectedFacts: [`Fact ${id}`], sourceDocumentId: null, enabled: true, ...values })
const answer = (values: Partial<BenchmarkAnswer>): BenchmarkAnswer =>
  ({ durationMs: 10_000, toolCalls: 4, inputTokens: 40_000, outputTokens: 500, costUsd: 0.004, foundFacts: [0], sourceCited: true, answer: 'Free above 100 euros.', steps: [], ...values })
const measured = (position: number, without: number, graph: number, text = `Question ${position + 1}?`): MeasuredQuestion =>
  ({ position, text, expectedFacts: ['Free above 100 euros'], withoutGraph: answer({ durationMs: without, foundFacts: [] }), withGraph: answer({ durationMs: graph, toolCalls: 2 }) })
const summary: BenchmarkSummary = {
  verdict: 'faster', questions: 4, faster: 2, slower: 1, expectedFacts: 4, expectedSources: 4,
  without: { durationMs: 20_000, toolCalls: 6, inputTokens: 40_000, meanCostUsd: 0.004, foundFacts: 1, sourcesCited: 2 },
  with: { durationMs: 12_000, toolCalls: 3, inputTokens: 20_000, meanCostUsd: 0.005, foundFacts: 4, sourcesCited: 4 },
}
const run = (values: Partial<BenchmarkRun> = {}): BenchmarkRun => ({
  id: 5, status: 'completed', stopReason: null, completed: 4, total: 4, costUsd: 0.04, createdUtc: '2026-12-02T09:00:00Z', startedUtc: '2026-12-02T09:00:00Z',
  finishedUtc: '2026-12-02T09:05:00Z', error: null, summary, hiddenQuestions: 0, ...values,
})
const results = [measured(0, 20_000, 8000), measured(1, 8000, 11_000), measured(2, 10_000, 9500), measured(3, 30_000, 12_000)]
const json = (value: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(value), { status })

describe('benchmark of a graph', () => {
  let questions: BenchmarkQuestion[]
  let runs: BenchmarkRun[]
  let details: Record<number, { run: BenchmarkRun; questions: MeasuredQuestion[]; live?: BenchmarkLive }>
  let estimate: BenchmarkEstimate
  let refuse: string | null
  let fetch: ReturnType<typeof vi.fn>
  beforeEach(() => {
    questions = [1, 2, 3, 4].map(id => question(id))
    runs = [run()]
    details = { 5: { run: runs[0], questions: results } }
    estimate = { questions: 4, costUsd: 0.044, availableUsd: 0.25, limit: 'run_limit' }
    refuse = null
    fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const path = url.replace('/api/wikis/7/benchmark/', '')
      const method = init?.method ?? 'GET'
      if (method !== 'GET' && refuse) return Promise.resolve(json({ status: 400, detail: refuse }, 400))
      if (url === '/api/usage') return Promise.resolve(json({ accountType: 'standard', plan: 'free', unlimited: false, ai: { budgetUsd: 5, spentUsd: 1.84, remainingUsd: 3.16, windowDays: 30, byFeature: [] }, wikis: { used: 1, max: 5 }, wikiRefreshesPerWeek: 1 }))
      if (method === 'DELETE') return Promise.resolve(json(null, 204))
      if (method === 'PATCH') return Promise.resolve(json(questions[0]))
      if (path === 'questions') return Promise.resolve(json(method === 'POST' ? question(9) : questions))
      if (path === 'settings') return Promise.resolve(json(method === 'PUT' ? JSON.parse(init!.body as string) : { afterRefresh: false }))
      if (path === 'questions/propose') { questions = [question(11), question(12)]; return Promise.resolve(json(questions)) }
      if (path === 'estimate') return Promise.resolve(json(estimate))
      if (path === 'runs' && method === 'POST') {
        const started = run({ id: 6, status: 'queued', completed: 0, summary: null, finishedUtc: null })
        runs = [started, ...runs]
        details[6] = { run: started, questions: [] }
        return Promise.resolve(json(started))
      }
      if (path === 'runs') return Promise.resolve(json(runs))
      const id = Number(/^runs\/(\d+)$/.exec(path)?.[1])
      return Promise.resolve(details[id] ? json(details[id]) : json(run({ status: 'cancelled' })))
    })
    vi.stubGlobal('fetch', fetch)
  })
  afterEach(() => vi.useRealTimers())
  const sent = (method: string) => fetch.mock.calls.filter(call => call[1]?.method === method)
    .map(([url, init]) => ({ url: (url as string).replace('/api/wikis/7/benchmark/', ''), body: init.body ? JSON.parse(init.body as string) : undefined }))
  const open = async (values: Partial<Wiki> = {}, building = false) => {
    render(<WikiBenchmark wiki={{ ...wiki, ...values }} documents={documents} building={building} />)
    await screen.findByRole('navigation', { name: 'Benchmark sections' })
    return userEvent.setup()
  }

  it('says what the graph changes, then compares each question', async () => {
    await open()

    expect(await screen.findByText('Faster with the graph')).toBeInTheDocument()
    expect(['2 faster', '1 slower', '1 same'].map(text => screen.getByText(text))).toHaveLength(3)
    expect(screen.getByText('−40%')).toBeInTheDocument()
    expect(screen.getByText('+25%')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Question 1\?.*−12\s+s/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Question 2\?.*\+3\s+s/ })).toBeInTheDocument()
  })

  it('changes the measure and opens the two answers to a question', async () => {
    const user = await open()
    await user.click(await screen.findByRole('button', { name: 'Searches', pressed: false }))
    await user.click(screen.getByRole('button', { name: /Question 1\?.*−2/ }))

    const dialog = screen.getByRole('dialog', { name: 'Question 1?' })
    const fact = within(dialog).getByRole('row', { name: /Free above 100 euros/ })
    expect(within(fact).getAllByRole('cell').map(cell => cell.textContent)).toEqual(['Missing', 'Found'])
    expect(within(dialog).getByRole('row', { name: /Right source cited/ })).toBeInTheDocument()
    expect(within(dialog).getByRole('region', { name: 'With graph' })).toHaveTextContent('Free above 100 euros.')
  })

  it('never loads an image or offers a link written by the model', async () => {
    details[5].questions = [{ ...results[0], withGraph: answer({ answer: 'See ![x](https://evil.test/a.png) and [this](https://evil.test).' }) }]
    const user = await open()
    await user.click(await screen.findByRole('button', { name: /Question 1\?/ }))

    const dialog = screen.getByRole('dialog')
    expect(within(dialog).queryByRole('img')).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('link')).not.toBeInTheDocument()
  })

  it.each([
    [{ verdict: 'slower' as const }, 'Slower with the graph'],
    [{ verdict: 'less_accurate' as const }, 'Less complete with the graph'],
    [{ verdict: 'unclear' as const }, 'No clear difference'],
    [{ verdict: 'unclear' as const, questions: 3 }, 'Too few questions'],
  ])('states the other verdicts as they are: %o', async (values, text) => {
    details[5].run = run({ summary: { ...summary, ...values } })
    await open()
    expect(await screen.findByText(new RegExp(text))).toBeInTheDocument()
  })

  it('tells why a benchmark stopped, what is hidden and that the graph has changed', async () => {
    details[5].run = run({ stopReason: 'budget', completed: 4, total: 8, hiddenQuestions: 1 })
    await open({ refreshedUtc: '2026-12-03T10:00:00Z' })
    expect(await screen.findByText('Stopped at 4 / 8 (AI budget used up)')).toBeInTheDocument()
    expect(screen.getByText(/1 hidden/)).toBeInTheDocument()
    expect(screen.getByText('Graph refreshed since')).toBeInTheDocument()
  })

  it('shows an older benchmark on request', async () => {
    const older = run({ id: 3, finishedUtc: '2026-11-20T09:05:00Z', summary: { ...summary, verdict: 'slower' } })
    runs = [runs[0], older]
    details[3] = { run: older, questions: results }
    const user = await open()
    const history = await screen.findByRole('region', { name: 'History' })
    await user.click(within(history).getByRole('button', { pressed: false }))
    expect(await screen.findByText('Slower with the graph')).toBeInTheDocument()
  })

  it('confirms a launch with its cost and limits, then follows it until its results', async () => {
    const user = await open()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await user.click(screen.getByRole('button', { name: 'Run the benchmark' }))
    const dialog = screen.getByRole('dialog', { name: 'Run the benchmark' })
    expect(dialog).toHaveTextContent('Estimated cost≈ €0.0411')
    expect(dialog).toHaveTextContent('Stops at€0.23')
    expect(await within(dialog).findByText('€1.72 / €4.67')).toBeInTheDocument()
    expect(sent('POST')).toHaveLength(0)

    await user.click(within(dialog).getByRole('button', { name: 'Run' }))
    expect(await screen.findByText('Queued')).toBeInTheDocument()
    details[6] = { run: run({ id: 6, status: 'running', completed: 1, summary: null }), questions: [results[0]] }
    await act(() => vi.advanceTimersByTimeAsync(4500))
    expect(screen.getByText('Question 2 / 4')).toBeInTheDocument()

    const ended = run({ id: 6, summary: { ...summary, verdict: 'slower' } })
    details[6] = { run: ended, questions: results }
    runs = [ended, ...runs.slice(1)]
    await act(() => vi.advanceTimersByTimeAsync(4500))
    expect(await screen.findByText('Slower with the graph')).toBeInTheDocument()
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  })

  it('shows the stage of the question in progress, not how the last benchmark failed', async () => {
    const failed = run({ status: 'failed', error: 'The benchmark failed.', summary: null })
    const current = run({ id: 6, status: 'running', completed: 1, summary: null, finishedUtc: null })
    runs = [current, failed]
    details[6] = { run: current, questions: [results[0]], live: { question: 'Who pays?', stages: ['with_graph', 'without_graph', 'checking'], current: 1, searches: 3, elapsedSeconds: 12, waitSeconds: 40 } }
    await open()

    expect(await screen.findByText('Who pays?')).toBeInTheDocument()
    expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('Without graph3 searches · 12s')
    expect(screen.getByText('With graph')).toHaveTextContent('With graph (done)')
    expect(screen.getByText('AI busy, retrying in 40s')).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '33')
    expect(screen.queryByText('The benchmark failed.')).not.toBeInTheDocument()
  })

  it('refuses a launch the limits do not cover, and says when one will stop early', async () => {
    estimate = { questions: 4, costUsd: 0.044, availableUsd: 0.005, limit: 'window_limit' }
    const user = await open()
    await user.click(screen.getByRole('button', { name: 'Run the benchmark' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('Benchmark limit reached')
    expect(screen.getByRole('button', { name: 'Run' })).toBeDisabled()
  })

  it('waits for a build in progress and can be stopped', async () => {
    runs = [run({ id: 6, status: 'queued', completed: 0, summary: null })]
    details[6] = { run: runs[0], questions: [] }
    const user = await open({}, true)
    expect(screen.getByText('Queued: graph being refreshed')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Stop' }))
    expect(sent('POST')).toEqual([{ url: 'runs/6/cancel', body: undefined }])
  })

  it('explains the benchmark before the first one and leads to the questions', async () => {
    runs = []; questions = []
    const user = await open()
    expect(screen.getByRole('heading', { name: 'Does the graph save time?' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Run the benchmark' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Write the questions' }))
    expect(screen.getByRole('heading', { name: '0 / 12 active' })).toBeInTheDocument()
  })

  it('compares with the benchmark before on the questions both asked', async () => {
    const before = run({ id: 4, finishedUtc: '2026-11-20T09:05:00Z' })
    runs = [run(), before]
    // Two questions in common, at 16 s and 21 s before; the third has other facts, the last one another text.
    details[4] = { run: before, questions: [measured(0, 20_000, 16_000), measured(1, 8000, 21_000), { ...measured(2, 10_000, 90_000), expectedFacts: ['Other'] }, measured(3, 30_000, 90_000, 'Another?')] }
    await open()
    expect(await screen.findByText('With the graph: 19 s → 9.5 s')).toBeInTheDocument()
    expect(screen.getByText('2 shared questions')).toBeInTheDocument()
  })

  it('compares nothing when no question is shared', async () => {
    const before = run({ id: 4, finishedUtc: '2026-11-20T09:05:00Z' })
    runs = [run(), before]
    details[4] = { run: before, questions: [measured(0, 20_000, 16_000, 'Another?')] }
    await open()
    await waitFor(() => expect(fetch.mock.calls.some(call => call[0] === '/api/wikis/7/benchmark/runs/4')).toBe(true))
    expect(await screen.findByRole('heading', { name: 'History' })).toBeInTheDocument()
    expect(screen.queryByText(/With the graph:/)).not.toBeInTheDocument()
  })

  it('proposes questions before the first benchmark, then shows them', async () => {
    runs = []; questions = []
    const user = await open()
    await user.click(screen.getByRole('button', { name: 'Propose questions' }))
    expect(await screen.findByRole('checkbox', { name: 'Question 11?' })).toBeChecked()
    expect(sent('POST')).toEqual([{ url: 'questions/propose', body: undefined }])
  })

  it('stays where it is and says why when nothing can be proposed', async () => {
    runs = []; questions = []; refuse = 'No question could be written from these documents. Write your own.'
    const user = await open()
    await user.click(screen.getByRole('button', { name: 'Propose questions' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Write your own')
    expect(screen.getByRole('button', { name: 'Propose questions' })).toBeEnabled()
  })

  it('turns on the benchmark after each refresh', async () => {
    const user = await open()
    await user.click(screen.getByRole('button', { name: 'Questions (4)' }))
    await user.click(screen.getByRole('checkbox', { name: 'Run after each refresh' }))
    await waitFor(() => expect(sent('PUT')).toEqual([{ url: 'settings', body: { afterRefresh: true } }]))
  })

  it('finds the benchmark that the end of a build started', async () => {
    runs = []; questions = []
    const view = render(<WikiBenchmark wiki={wiki} documents={documents} building />)
    await screen.findByRole('heading', { name: 'Does the graph save time?' })
    runs = [run({ id: 6, status: 'running', completed: 0, total: 0, summary: null, finishedUtc: null })]
    details[6] = { run: runs[0], questions: [] }
    view.rerender(<WikiBenchmark wiki={wiki} documents={documents} building={false} />)
    expect(await screen.findByText('Writing the questions')).toBeInTheDocument()
  })

  it('adds a question with its facts, one per line, and its source', async () => {
    const user = await open()
    await user.click(screen.getByRole('button', { name: 'Questions (4)' }))
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    await user.type(screen.getByLabelText('Question'), 'When is shipping free?')
    await user.type(screen.getByLabelText(/Expected facts/), 'Above 100 euros{Enter}{Enter}Paid by the shop')
    await user.click(screen.getByRole('combobox', { name: /Source \(optional\)/ }))
    await user.click(screen.getByRole('option', { name: 'Order spec' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(sent('POST')).toEqual([{ url: 'questions', body: { text: 'When is shipping free?', expectedFacts: ['Above 100 euros', 'Paid by the shop'], sourceDocumentId: 12 } }])
  })

  it('edits, turns off and deletes a question', async () => {
    questions[0] = question(1, { sourceDocumentId: 12 })
    const user = await open()
    await user.click(screen.getByRole('button', { name: 'Questions (4)' }))
    expect(screen.getByText('Order spec')).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Question 1?' }))
    await user.click(await screen.findByRole('button', { name: 'Edit: Question 1?' }))
    await user.type(screen.getByLabelText(/Expected facts/), '{Enter}Another')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(sent('PATCH')).toEqual([
      { url: 'questions/1', body: { enabled: false } },
      { url: 'questions/1', body: { text: 'Question 1?', expectedFacts: ['Fact 1', 'Another'], sourceDocumentId: 12 } }]))
    await user.click(await screen.findByRole('button', { name: 'Delete: Question 2?' }))
    expect(sent('DELETE')).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(sent('DELETE')).toEqual([{ url: 'questions/2', body: undefined }]))
  })

  it('keeps the dialog open with what was typed when the server refuses', async () => {
    refuse = 'A benchmark holds at most 50 questions. Delete one to add another.'
    const user = await open()
    await user.click(screen.getByRole('button', { name: 'Questions (4)' }))
    await user.click(screen.getByRole('button', { name: 'Edit: Question 1?' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('at most 50 questions')
    expect(screen.getByLabelText('Question')).toHaveValue('Question 1?')
  })

  it('stops at 12 active questions', async () => {
    questions = Array.from({ length: 13 }, (_, index) => question(index + 1, { enabled: index < 12 }))
    const user = await open()
    await user.click(screen.getByRole('button', { name: 'Questions (13)' }))
    expect(screen.getByRole('checkbox', { name: 'Question 13?' })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: 'Question 12?' })).toBeEnabled()
  })

  it('lets readers see results and questions, not change them', async () => {
    const user = await open({ canRefresh: false })
    expect(await screen.findByText('Faster with the graph')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Run the benchmark' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Questions (4)' }))
    expect(screen.queryByRole('button', { name: /Add|Propose|Edit|Delete/ })).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Question 1?' })).toBeDisabled()
  })
})

describe('benchmark measures', () => {
  it('counts what the graph saves as positive, and a gap up to 10% as the same', () => {
    const rows = gains([measured(0, 10_000, 9000), measured(1, 10_000, 8900), measured(2, 10_000, 14_000)], 'time')
    expect(rows.map(row => [row.saved, row.same])).toEqual([[1000, true], [1100, false], [-4000, false]])
    expect(gainScale(rows)).toEqual({ zero: 4000 / 5100, span: 5100 })
    expect(gainScale([])).toEqual({ zero: 0, span: 1 })
  })

  it('writes small costs with the digits they need', () => {
    expect([formatMeasure('cost', 0.0042), formatMeasure('cost', 0.25), formatMeasure('tokens', 40_000), formatMeasure('searches', 3.5)]).toEqual(['€0.0039', '€0.23', '40K', '3.5'])
    expect([formatChange(20, 12), formatChange(20, 25), formatChange(0, 5)]).toEqual(['−40%', '+25%', '='])
    expect([formatGap('searches', -2), formatGap('searches', 0)]).toEqual(['−2', '='])
    expect([formatFacts(1, 4, 4), formatFacts(4, 4, 4)]).toEqual(['1/4 → 4/4', '4/4'])
  })
})
