import { messages } from '../i18n'

/** HTTP status of a failed request, when the error came from the server. */
export const errorStatus = (error: unknown) => (error as { status?: number } | null)?.status
/** Stable code of a failed request (`ai_budget_exhausted`, `wiki_limit_reached`, `wiki_refresh_limit`…), when the server gave one. */
export const errorCode = (error: unknown) => (error as { code?: string } | null)?.code
/** When a refused action becomes possible again, for refusals that only wait for time. */
export const errorRetryAfter = (error: unknown) => (error as { retryAfterUtc?: string } | null)?.retryAfterUtc
export const errorMessage = (error: unknown) => error instanceof TypeError
  ? messages().errors.network
  : error instanceof Error ? error.message : messages().errors.generic
