import type { ChatStep } from './chat'
import { request } from './client'
import type { WikiRunStatus } from './wiki'

export interface BenchmarkQuestion { id: number; text: string; expectedFacts: string[]; sourceDocumentId: number | null; enabled: boolean }
/** Null or left out does not change; a `sourceDocumentId` of 0 removes the source. */
export interface BenchmarkQuestionChanges { text?: string; expectedFacts?: string[]; sourceDocumentId?: number | null; enabled?: boolean }
/** `afterRefresh` starts a benchmark after each refresh of the graph; the first build always starts one. */
export interface BenchmarkSettings { afterRefresh: boolean }
/** The limit that applies: of one benchmark, of all the user's benchmarks over the budget window, or the AI budget. */
export type BenchmarkLimit = 'run_limit' | 'window_limit' | 'budget'
/** `costUsd` is for all the active questions, `availableUsd` what a benchmark started now may spend. */
export interface BenchmarkEstimate { questions: number; costUsd: number; availableUsd: number; limit: BenchmarkLimit }
/** Medians over the questions, except the mean cost and the sums of facts and sources. */
export interface BenchmarkSide { durationMs: number; toolCalls: number; inputTokens: number; meanCostUsd: number; foundFacts: number; sourcesCited: number }
export interface BenchmarkSummary {
  verdict: 'faster' | 'slower' | 'less_accurate' | 'unclear'
  questions: number; faster: number; slower: number; expectedFacts: number; expectedSources: number
  without: BenchmarkSide; with: BenchmarkSide
}
export interface BenchmarkRun {
  /** `total` is 0 until a benchmark that started by itself has its questions. */
  id: number; status: WikiRunStatus; stopReason: BenchmarkLimit | null; completed: number; total: number; costUsd: number
  createdUtc: string; startedUtc: string | null; finishedUtc: string | null; error: string | null
  /** Null until a question the user may see was measured; `hiddenQuestions` rest on documents they cannot read. */
  summary: BenchmarkSummary | null; hiddenQuestions: number
}
/** `foundFacts` are indexes in the expected facts of the question. */
export interface BenchmarkAnswer {
  durationMs: number; toolCalls: number; inputTokens: number; outputTokens: number; costUsd: number
  foundFacts: number[]; sourceCited: boolean | null; answer: string; steps: { step: ChatStep; ms: number }[]
}
export interface MeasuredQuestion { position: number; text: string; expectedFacts: string[]; withoutGraph: BenchmarkAnswer; withGraph: BenchmarkAnswer }
export type BenchmarkStage = 'without_graph' | 'with_graph' | 'checking'
/** The question in progress: its stages in order and `current`, the one it is at. `waitSeconds` is set while the model is saturated. */
export interface BenchmarkLive { question: string | null; stages: BenchmarkStage[]; current: number; searches: number; elapsedSeconds: number; waitSeconds: number | null }
export interface BenchmarkRunDetail { run: BenchmarkRun; questions: MeasuredQuestion[]; live?: BenchmarkLive | null }

const path = (wikiId: number, rest: string) => `/api/wikis/${wikiId}/benchmark/${rest}`
export const listBenchmarkQuestions = (wikiId: number, signal?: AbortSignal) => request<BenchmarkQuestion[]>(path(wikiId, 'questions'), { signal })
export const addBenchmarkQuestion = (wikiId: number, question: BenchmarkQuestionChanges) =>
  request<BenchmarkQuestion>(path(wikiId, 'questions'), { method: 'POST', body: JSON.stringify(question) })
/** Adds questions the model writes from the documents; answers with those it added. */
export const proposeBenchmarkQuestions = (wikiId: number) => request<BenchmarkQuestion[]>(path(wikiId, 'questions/propose'), { method: 'POST' })
export const updateBenchmarkQuestion = (wikiId: number, id: number, changes: BenchmarkQuestionChanges) =>
  request<BenchmarkQuestion>(path(wikiId, `questions/${id}`), { method: 'PATCH', body: JSON.stringify(changes) })
export const deleteBenchmarkQuestion = (wikiId: number, id: number) => request<void>(path(wikiId, `questions/${id}`), { method: 'DELETE' })
export const getBenchmarkSettings = (wikiId: number, signal?: AbortSignal) => request<BenchmarkSettings>(path(wikiId, 'settings'), { signal })
export const saveBenchmarkSettings = (wikiId: number, settings: BenchmarkSettings) =>
  request<BenchmarkSettings>(path(wikiId, 'settings'), { method: 'PUT', body: JSON.stringify(settings) })
export const getBenchmarkEstimate = (wikiId: number, signal?: AbortSignal) => request<BenchmarkEstimate>(path(wikiId, 'estimate'), { signal })
export const startBenchmark = (wikiId: number) => request<BenchmarkRun>(path(wikiId, 'runs'), { method: 'POST' })
export const listBenchmarkRuns = (wikiId: number, signal?: AbortSignal) => request<BenchmarkRun[]>(path(wikiId, 'runs'), { signal })
export const getBenchmarkRun = (wikiId: number, runId: number, signal?: AbortSignal) => request<BenchmarkRunDetail>(path(wikiId, `runs/${runId}`), { signal })
export const cancelBenchmark = (wikiId: number, runId: number) => request<BenchmarkRun>(path(wikiId, `runs/${runId}/cancel`), { method: 'POST' })
