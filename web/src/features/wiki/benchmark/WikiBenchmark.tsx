import { useState } from 'react'
import { ChartBarHorizontalIcon, ListChecksIcon, PlayIcon, StopIcon } from '@phosphor-icons/react'
import type { Icon } from '@phosphor-icons/react'
import type { Doc, Wiki } from '../../../api'
import { Button, Notice } from '../../../components/ui'
import { useI18n } from '../../../i18n'
import { BenchmarkIntro } from './BenchmarkIntro'
import { BenchmarkLaunch } from './BenchmarkLaunch'
import { BenchmarkProgress } from './BenchmarkProgress'
import { BenchmarkQuestions } from './BenchmarkQuestions'
import { BenchmarkResults } from './BenchmarkResults'
import { useBenchmark } from './useBenchmark'

/**
 * What the graph brings to searches: the same questions asked with and without it. `building` tells that a run of the
 * graph is active, which a benchmark waits for.
 */
export function WikiBenchmark({ wiki, documents, building }: { wiki: Wiki; documents: Doc[]; building: boolean }) {
  const { t } = useI18n()
  const state = useBenchmark(wiki.id, building)
  const { questions, runs, active, error, busy } = state
  const [tab, setTab] = useState<'results' | 'questions'>('results')
  const [launching, setLaunching] = useState(false)
  if (!questions) return error ? <Notice>{error}</Notice> : <p role="status" className="text-sm text-muted">{t.benchmark.loading}</p>
  const canWrite = wiki.canRefresh
  const launch = canWrite && (active
    ? <Button variant="secondary" busy={busy} onClick={() => void state.cancel()}><StopIcon size={18} aria-hidden />{t.benchmark.stop}</Button>
    : <Button disabled={busy || !questions.some(question => question.enabled)} onClick={() => setLaunching(true)}><PlayIcon size={18} aria-hidden />{t.benchmark.launch}</Button>)
  const option = (name: typeof tab, Shape: Icon, label: string) => <button type="button" aria-pressed={tab === name} onClick={() => setTab(name)}
    className={`-mb-px inline-flex min-h-11 items-center gap-2 border-b-2 py-2.5 text-[15px] font-medium transition-colors ${tab === name ? 'border-ink text-ink' : 'border-transparent text-muted hover:text-ink'}`}><Shape size={18} aria-hidden />{label}</button>
  return <div className="space-y-6 pt-2">
    <div className="flex flex-wrap items-end gap-x-6 gap-y-2 border-b border-line">
      <nav aria-label={t.benchmark.sections} className="flex gap-6">{option('results', ChartBarHorizontalIcon, t.benchmark.results)}{option('questions', ListChecksIcon, t.benchmark.questions(questions.length))}</nav>
      {/* The first launch is offered by the introduction itself. */}
      {(runs.length > 0 || tab === 'questions') && <div className="mb-2 ml-auto">{launch}</div>}
    </div>
    {error && <Notice>{error}</Notice>}
    {tab === 'questions' ? <BenchmarkQuestions wikiId={wiki.id} questions={questions} documents={documents} state={state} canWrite={canWrite} />
      : <>
        {active && <BenchmarkProgress run={active} detail={state.progress} building={building} />}
        {runs.length === 0 ? <BenchmarkIntro questions={questions} canWrite={canWrite} launch={launch} busy={busy} onQuestions={() => setTab('questions')}
          onPropose={() => void state.propose().then(proposed => { if (proposed) setTab('questions') })} />
          : <BenchmarkResults wiki={wiki} runs={runs} detail={state.detail} previous={state.previous} onShow={state.show} />}
      </>}
    {launching && <BenchmarkLaunch estimate={state.estimate} building={building} busy={busy} onClose={() => setLaunching(false)}
      onConfirm={() => void state.start().then(started => { setLaunching(false); if (started) setTab('results') })} />}
  </div>
}
