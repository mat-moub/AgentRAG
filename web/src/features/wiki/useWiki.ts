import { useCallback, useEffect, useRef, useState } from 'react'
import * as api from '../../api'
import { formatDateTime, useI18n } from '../../i18n'

/** The wiki of a folder and its current or last run, with what the user can ask of them. `wiki` is undefined while it loads, null without one. */
export function useWiki(folderId: number) {
  const { t } = useI18n()
  const [wiki, setWiki] = useState<api.Wiki | null | undefined>(undefined)
  const [status, setStatus] = useState<api.WikiStatus | null>(null)
  const [run, setRun] = useState<api.WikiRun | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const loaded = useRef(0)

  const wikiId = wiki?.id
  const reload = useCallback(async (signal?: AbortSignal) => {
    const ticket = ++loaded.current
    try {
      const wikis = (await api.listWikis(signal)) ?? []
      if (signal?.aborted || ticket !== loaded.current) return
      const found = wikis.find(item => item.folderId === folderId) ?? null
      setWiki(found)
      setRun(found?.lastRun ?? null)
      setStatus(found ? await api.getWikiStatus(found.id, signal) : null)
      setError('')
    } catch (e) { if (!signal?.aborted) { setError(api.errorMessage(e)); setWiki(current => current === undefined ? null : current) } }
  }, [folderId])
  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => { void reload(controller.signal) }, 0)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [reload])

  // The run goes on server-side whatever happens here: attach to it whenever one is active, and detach when the view goes away.
  const activeRunId = api.wikiRunActive(run) ? run?.id : undefined
  useEffect(() => {
    if (wikiId === undefined || activeRunId === undefined) return
    const controller = new AbortController()
    api.watchWikiRun(wikiId, activeRunId, event => { if (!controller.signal.aborted && event.run) setRun(event.run) }, controller.signal)
      .catch(e => { if (!controller.signal.aborted) setError(api.errorMessage(e)) })
      .finally(() => { if (!controller.signal.aborted) void reload() })
    return () => controller.abort()
  }, [wikiId, activeRunId, attempt, reload])

  // Creating a wiki also starts its first build: an empty wiki is of no use to anyone.
  async function create(language: string) {
    setBusy(true); setError('')
    try {
      const created = await api.createWiki(folderId, language.trim() || undefined)
      setWiki(created)
      setRun(await api.startWikiRun(created.id, 'incremental'))
    }
    catch (e) {
      const message = api.errorStatus(e) === 409 ? t.wiki.alreadyExists : api.errorMessage(e)
      // Reloading clears the errors of loading; the refusal is shown once the wiki is up to date.
      await reload()
      setError(message)
    }
    finally { setBusy(false) }
  }
  async function start(mode: api.WikiRunMode) {
    if (!wiki) return
    setBusy(true); setError('')
    try { setRun(await api.startWikiRun(wiki.id, mode)) }
    catch (e) {
      const retry = api.errorCode(e) === 'wiki_refresh_limit' ? api.errorRetryAfter(e) : undefined
      const message = api.errorStatus(e) === 409 ? t.wiki.alreadyRefreshing : retry ? t.wiki.nextRefresh(formatDateTime(retry)) : api.errorMessage(e)
      await reload()
      setError(message)
    }
    finally { setBusy(false) }
  }
  async function cancel() {
    if (!wiki || !run) return
    setBusy(true); setError('')
    try { setRun(await api.cancelWikiRun(wiki.id, run.id)) }
    catch (e) { setError(api.errorMessage(e)) }
    finally { setBusy(false) }
  }
  /** Follows the active run again after its progress was lost. */
  const reconnect = () => { setError(''); setAttempt(value => value + 1) }

  return { wiki, status, run, error, busy, create, start, cancel, reconnect }
}

export type WikiState = ReturnType<typeof useWiki>
