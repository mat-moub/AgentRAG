import { formatDateTime, messages } from '../i18n'
import { request, streamEvents } from './client'

/** A connected Git repository (GitHub or Azure DevOps). Its files are the documents of `folderId`. The access token is never sent back. */
export interface Repository {
  id: number; folderId: number; repository: string; branch: string; provider?: 'github' | 'azuredevops'
  lastSyncedCommit: string | null; lastSyncedUtc: string | null; lastError: string | null
  documents: number; canSync: boolean
}
export interface SyncProgress { stage: 'listing' | 'fetching' | 'completed'; completed: number; total: number; path?: string | null }
export interface SyncSummary { commit: string; added: number; updated: number; removed: number; unchanged: number; skipped: number }
type RepositorySyncEvent =
  | { type: 'progress'; progress: SyncProgress }
  | { type: 'completed'; summary: SyncSummary }
  | { type: 'error'; error: string }
  | { type: 'heartbeat' }
export const repositoryHostName = (provider?: string) => provider === 'azuredevops' ? 'Azure DevOps' : 'GitHub'
/** Git host recognised in what the user typed, mirroring the server's rules closely enough to show the right token hint. */
export const repositoryHostOf = (address: string): 'github' | 'azuredevops' | null => {
  const text = address.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^[^/@]*@/, '')
  if (text.startsWith('dev.azure.com/') || /^[a-z0-9-]+\.visualstudio\.com\//.test(text)) return 'azuredevops'
  if (text.startsWith('github.com/') || /^[a-z0-9_.-]+\/[a-z0-9_.-]+$/.test(text)) return 'github'
  return null
}
export const repositoryStatus = (repository: Repository) => repository.lastSyncedUtc
  ? messages().repository.synchronised(formatDateTime(repository.lastSyncedUtc), repository.lastSyncedCommit?.slice(0, 7) ?? '')
  : messages().repository.notSynchronised
export const connectRepository = (repository: string, accessToken: string, branch: string, parentFolderId: number | null) =>
  request<Repository>('/api/repositories', { method: 'POST', body: JSON.stringify({ repository, token: accessToken, branch: branch || null, parentFolderId }) })
export const replaceRepositoryToken = (id: number, accessToken: string) => request<void>(`/api/repositories/${id}/token`, { method: 'PUT', body: JSON.stringify({ token: accessToken }) })
export const disconnectRepository = (id: number) => request<void>(`/api/repositories/${id}`, { method: 'DELETE' })

/** Fetches the files changed since the last synchronisation, reporting progress as they are saved. */
export async function syncRepository(id: number, onProgress?: (progress: SyncProgress) => void, signal?: AbortSignal): Promise<SyncSummary> {
  for await (const event of streamEvents<RepositorySyncEvent>(`/api/repositories/${id}/sync`, {}, signal)) {
    if (event.type === 'progress') onProgress?.(event.progress)
    if (event.type === 'error') throw new Error(event.error)
    if (event.type === 'completed') return event.summary
  }
  throw new Error(messages().errors.syncStreamEnded)
}
