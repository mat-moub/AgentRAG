import { query, request } from './client'
import type { AccountType } from './session'

export type AiFeature = 'ask' | 'wiki' | 'ocr' | 'benchmark' | 'indexing' | 'search'
/** The caller's quotas. `ai.spentUsd` counts questions and wiki builds over the last `ai.windowDays` days. */
export interface Usage {
  accountType: AccountType; plan: string; unlimited: boolean
  ai: { budgetUsd: number; spentUsd: number; remainingUsd: number; windowDays: number; byFeature: { feature: AiFeature; costUsd: number }[] }
  wikis: { used: number; max: number }
  wikiRefreshesPerWeek: number
}
export const getUsage = (signal?: AbortSignal) => request<Usage>('/api/usage', { signal })

/** An account as admins see it: `aiBudgetUsdOverride` is a credit set in place of the plan's budget. */
export interface AdminUser {
  id: string; email: string | null; displayName: string | null; accountType: AccountType; adminByConfiguration: boolean; plan: string
  aiBudgetUsdOverride: number | null; aiBudgetUsd: number; aiSpentUsd: number; wikis: number
}
export interface AdminUserPage { users: AdminUser[]; total: number; plans: string[]; accountTypes: AccountType[] }
/** `setAiBudget` with `aiBudgetUsd: null` goes back to the plan's budget. */
export interface AdminUserChanges { accountType?: AccountType; plan?: string; setAiBudget?: boolean; aiBudgetUsd?: number | null }
export interface AiUsageEntry {
  id: number; userId: string | null; email: string | null; feature: AiFeature; model: string
  inputTokens: number; cachedInputTokens: number; outputTokens: number; costUsd: number; wikiRunId: number | null; createdUtc: string
}
export interface AiUsageTotal { key: string; inputTokens: number; outputTokens: number; costUsd: number; calls: number }
export interface AiUsagePage { entries: AiUsageEntry[]; total: number; totalCostUsd: number; byFeature: AiUsageTotal[]; byModel: AiUsageTotal[] }
export const adminPageSize = 50
export const listAdminUsers = (search = '', page = 1, signal?: AbortSignal) =>
  request<AdminUserPage>('/api/admin/users' + query({ query: search || undefined, page }), { signal })
export const updateAdminUser = (id: string, changes: AdminUserChanges) =>
  request<AdminUser>(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(changes) })
export const listAiUsage = (filter: { userId?: string; feature?: AiFeature; page?: number } = {}, signal?: AbortSignal) =>
  request<AiUsagePage>('/api/admin/usage' + query(filter), { signal })
