import { getLocale } from '../i18n'

export const BASE = import.meta.env.VITE_API_URL ?? ''
const AUTH_BASE = (import.meta.env.VITE_AUTH_URL ?? (import.meta.env.DEV ? 'http://127.0.0.1:5000' : BASE)).replace(/\/$/, '')
/** Server pages open in the interface language; the server remembers it for the next pages of the visit. */
const serverPage = (path: string) => `${AUTH_BASE}${path}?lang=${getLocale()}`
export const publicPageUrl = (path: '/about' | '/connect' | '/support' | '/privacy' | '/terms') => serverPage(path)
/** The MCP endpoint AI assistants connect to, on the server that serves the sign-in pages. */
export const mcpServerUrl = () => `${AUTH_BASE || window.location.origin}/mcp`
export const googleSignInUrl = () => serverPage('/account/google/start')
export const googleLinkUrl = () => serverPage('/account/link')
