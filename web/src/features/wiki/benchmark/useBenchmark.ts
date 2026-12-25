import { useCallback, useEffect, useState } from 'react'
import * as api from '../../../api'

/** Time between two looks at a benchmark in progress: a stage of a question takes about ten seconds. */
const POLL_MS = 2500

/**
 * The benchmark of a wiki: its questions, its runs and what one would cost now. `detail` is the run on screen: the one
 * chosen with `show`, else the last one that measured something; `previous` is the one measured before it. `progress` follows the run in progress.
 * The end of a build (`building`) may have queued a benchmark, so everything is read again then.
 */
export function useBenchmark(wikiId: number, building: boolean) {
  const [questions, setQuestions] = useState<api.BenchmarkQuestion[] | null>(null)
  const [runs, setRuns] = useState<api.BenchmarkRun[]>([])
  const [estimate, setEstimate] = useState<api.BenchmarkEstimate | null>(null)
  const [settings, setSettings] = useState<api.BenchmarkSettings | null>(null)
  const [detail, setDetail] = useState<api.BenchmarkRunDetail | null>(null)
  const [previous, setPrevious] = useState<api.BenchmarkRunDetail | null>(null)
  const [progress, setProgress] = useState<api.BenchmarkRunDetail | null>(null)
  const [chosen, setChosen] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async (signal?: AbortSignal) => {
    try {
      const [nextQuestions, nextRuns, nextEstimate, nextSettings] = await Promise.all([
        api.listBenchmarkQuestions(wikiId, signal), api.listBenchmarkRuns(wikiId, signal), api.getBenchmarkEstimate(wikiId, signal),
        api.getBenchmarkSettings(wikiId, signal)])
      if (signal?.aborted) return
      setQuestions(nextQuestions); setRuns(nextRuns); setEstimate(nextEstimate); setSettings(nextSettings); setError('')
    } catch (e) { if (!signal?.aborted) setError(api.errorMessage(e)) }
  }, [wikiId])
  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => { void reload(controller.signal) }, 0)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [reload, building])

  const active = runs.find(run => api.wikiRunActive(run)) ?? null
  const activeId = active?.id
  // The benchmark goes on server-side whatever happens here: look at it while this view is open.
  useEffect(() => {
    if (activeId === undefined) return
    const controller = new AbortController()
    let timer = 0
    async function look() {
      try {
        const next = await api.getBenchmarkRun(wikiId, activeId!, controller.signal)
        if (controller.signal.aborted) return
        setError('')
        if (!api.wikiRunActive(next.run)) { setChosen(null); setProgress(null); await reload(controller.signal); return }
        setProgress(next)
      } catch (e) { if (!controller.signal.aborted) setError(api.errorMessage(e)) }
      // A failed look is tried again: losing the network does not stop the benchmark.
      if (!controller.signal.aborted) timer = window.setTimeout(() => { void look() }, POLL_MS)
    }
    void look()
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [wikiId, activeId, reload])

  const measured = runs.filter(run => run.summary && !api.wikiRunActive(run))
  const shownId = chosen ?? measured[0]?.id
  useEffect(() => {
    if (shownId === undefined) return
    const controller = new AbortController()
    api.getBenchmarkRun(wikiId, shownId, controller.signal)
      .then(next => { if (!controller.signal.aborted) setDetail(next) })
      .catch(e => { if (!controller.signal.aborted) setError(api.errorMessage(e)) })
    return () => controller.abort()
  }, [wikiId, shownId])

  // The benchmark measured before the one on screen, to compare them. Only an extra: its absence says nothing.
  const previousId = measured[measured.findIndex(run => run.id === shownId) + 1]?.id
  useEffect(() => {
    if (shownId === undefined || previousId === undefined) return
    const controller = new AbortController()
    api.getBenchmarkRun(wikiId, previousId, controller.signal)
      .then(next => { if (!controller.signal.aborted) setPrevious(next) })
      .catch(() => { /* the results stay readable without the comparison */ })
    return () => controller.abort()
  }, [wikiId, shownId, previousId])

  /** Runs a change, then reads everything again; true once it is done. */
  async function change(action: () => Promise<unknown>) {
    setBusy(true); setError('')
    try { await action(); await reload(); return true }
    catch (e) {
      const message = api.errorMessage(e)
      await reload()
      setError(message)
      return false
    }
    finally { setBusy(false) }
  }
  return {
    questions, runs, estimate, settings, active, error, busy, show: setChosen, reload,
    detail: detail?.run.id === shownId ? detail : null,
    previous: previous && previous.run.id === previousId ? previous : null,
    progress: progress?.run.id === activeId ? progress : null,
    start: () => change(() => api.startBenchmark(wikiId)),
    cancel: () => change(() => activeId === undefined ? Promise.resolve() : api.cancelBenchmark(wikiId, activeId)),
    propose: () => change(() => api.proposeBenchmarkQuestions(wikiId)),
    measureAfterRefresh: (afterRefresh: boolean) => change(() => api.saveBenchmarkSettings(wikiId, { afterRefresh })),
    enable: (id: number, enabled: boolean) => change(() => api.updateBenchmarkQuestion(wikiId, id, { enabled })),
    remove: (id: number) => change(() => api.deleteBenchmarkQuestion(wikiId, id)),
  }
}

export type BenchmarkState = ReturnType<typeof useBenchmark>
