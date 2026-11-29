import { useEffect, useRef, useState } from 'react'
import { Button, Dialog, Field, Notice } from '../../components/ui'
import * as api from '../../api'
import { useI18n } from '../../i18n'
import type { LibraryAction } from './Library'
import type { LibraryState } from './useLibrary'

/** Connect, synchronise or disconnect a Git repository (GitHub, Azure DevOps) whose files are mirrored into a library folder. */
export function RepositoryDialog({ action, state, onAction, onClose }: {
  action: LibraryAction; state: LibraryState; onAction: (action: LibraryAction) => void; onClose: () => void
}) {
  const { t } = useI18n()
  const repository = state.repositories?.find(r => r.folderId === action.folder?.id)
  const [name, setName] = useState('')
  const [branch, setBranch] = useState('')
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState<api.SyncProgress | null>(null)
  const [summary, setSummary] = useState<api.SyncSummary | null>(null)
  const running = useRef<AbortController | null>(null)
  useEffect(() => () => running.current?.abort(), [])

  // Closing the dialog stops a running synchronisation; files already saved are kept.
  const close = () => { running.current?.abort(); onClose() }
  const errorView = error && <Notice>{error}</Notice>
  const host = api.repositoryHostOf(name)
  const tokenHint = (host === 'azuredevops' ? t.repositoryDialog.tokenAzure
    : host === 'github' ? t.repositoryDialog.tokenGitHub
      : t.repositoryDialog.tokenAny) + t.repositoryDialog.tokenStored

  async function connect() {
    setBusy(true); setError('')
    try {
      const created = await api.connectRepository(name.trim(), token.trim(), branch.trim(), action.parentId ?? null)
      await state.refresh()
      onAction({ kind: 'sync', folder: { id: created.folderId } as api.Folder })
    } catch (e) { setError(api.errorMessage(e)); setBusy(false) }
  }

  async function synchronise(id: number) {
    const controller = new AbortController()
    running.current = controller
    setBusy(true); setError(''); setSummary(null); setProgress({ stage: 'listing', completed: 0, total: 0 })
    try {
      setSummary(await api.syncRepository(id, setProgress, controller.signal))
    } catch (e) { if (!controller.signal.aborted) setError(api.errorMessage(e)) }
    finally {
      if (!controller.signal.aborted) { setBusy(false); setProgress(null) }
      await state.refresh()
    }
  }

  async function run(operation: () => Promise<unknown>) {
    setBusy(true); setError('')
    try { await operation(); await state.refresh(); onClose() }
    catch (e) { setError(api.errorMessage(e)); setBusy(false) }
  }

  if (action.kind === 'connect') return <Dialog title={t.repositoryDialog.connectTitle} description={t.repositoryDialog.connectDescription} onClose={close} dismissible={!busy}>
    <form className="space-y-5" onSubmit={e => { e.preventDefault(); void connect() }}>
      <p className="break-words text-xs text-muted">{t.library.location(state.folders.find(f => f.id === action.parentId)?.path ?? t.library.myLibraryPrivate)}</p>
      <Field label={t.repositoryDialog.address} hint={t.repositoryDialog.addressHint} autoFocus required maxLength={500} value={name} onChange={e => setName(e.target.value)} disabled={busy} />
      <Field label={t.repositoryDialog.branch} hint={t.repositoryDialog.branchHint} maxLength={255} value={branch} onChange={e => setBranch(e.target.value)} disabled={busy} />
      <Field label={t.repositoryDialog.token} hint={tokenHint} type="password" autoComplete="off" required maxLength={500} value={token} onChange={e => setToken(e.target.value)} disabled={busy} />
      {errorView}
      <div className="flex justify-end gap-2"><Button variant="secondary" onClick={close} disabled={busy}>{t.common.cancel}</Button><Button type="submit" busy={busy} disabled={!name.trim() || !token.trim()}>{t.repositoryDialog.connect}</Button></div>
    </form>
  </Dialog>

  if (!repository) return <Dialog title={t.repositoryDialog.unavailableTitle} onClose={onClose}><p className="text-sm leading-6 text-muted">{t.repositoryDialog.unavailableText}</p><Button className="mt-5" onClick={onClose}>{t.common.close}</Button></Dialog>

  if (action.kind === 'disconnect') return <Dialog title={t.repositoryDialog.disconnectTitle(repository.repository)} onClose={close} dismissible={!busy}>
    <p className="mb-5 text-sm leading-6 text-muted">{t.repositoryDialog.disconnectText(repository.documents, api.repositoryHostName(repository.provider))}</p>
    {errorView}<div className="mt-5 flex justify-end gap-2"><Button variant="secondary" onClick={close} disabled={busy}>{t.common.cancel}</Button><Button variant="danger" busy={busy} onClick={() => void run(() => api.disconnectRepository(repository.id))}>{t.repositoryDialog.disconnect}</Button></div>
  </Dialog>

  if (action.kind === 'token') return <Dialog title={t.repositoryDialog.tokenTitle(repository.repository)} onClose={close} dismissible={!busy}>
    <form className="space-y-5" onSubmit={e => { e.preventDefault(); void run(() => api.replaceRepositoryToken(repository.id, token.trim())) }}>
      <Field label={t.repositoryDialog.newToken} hint={t.repositoryDialog.newTokenHint} type="password" autoComplete="off" autoFocus required maxLength={500} value={token} onChange={e => setToken(e.target.value)} disabled={busy} />
      {errorView}
      <div className="flex justify-end gap-2"><Button variant="secondary" onClick={close} disabled={busy}>{t.common.cancel}</Button><Button type="submit" busy={busy} disabled={!token.trim()}>{t.repositoryDialog.replace}</Button></div>
    </form>
  </Dialog>

  return <Dialog title={t.repositoryDialog.syncTitle(repository.repository)} description={t.repositoryDialog.syncDescription(repository.branch, api.repositoryStatus(repository))} onClose={close}>
    <p className="text-sm leading-6 text-muted">{t.repositoryDialog.syncText}</p>
    {progress && <p role="status" className="mt-4 break-words text-sm leading-6">{progress.stage === 'listing' ? t.repositoryDialog.listing : t.repositoryDialog.fetching(Math.min(progress.completed + 1, progress.total), progress.total)}{progress.path && <><br /><span className="text-xs text-muted">{progress.path}</span></>}</p>}
    {summary && <p role="status" className="mt-4 text-sm leading-6">{t.repositoryDialog.summary(summary.commit.slice(0, 7), summary.added, summary.updated, summary.removed, summary.unchanged, summary.skipped)}</p>}
    {!busy && !summary && repository.lastError && !error && <div className="mt-4"><Notice>{t.repositoryDialog.lastAttempt(repository.lastError)}</Notice></div>}
    {error && <div className="mt-4">{errorView}</div>}
    <div className="mt-5 flex justify-end gap-2"><Button variant="secondary" onClick={close}>{busy ? t.repositoryDialog.stop : t.common.close}</Button>{!summary && <Button busy={busy} onClick={() => void synchronise(repository.id)}>{t.repositoryDialog.syncNow}</Button>}</div>
  </Dialog>
}
