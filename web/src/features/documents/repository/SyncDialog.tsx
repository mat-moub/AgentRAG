import { useEffect, useRef, useState } from 'react'
import { Button, Dialog, DialogFooter, Notice } from '../../../components/ui'
import * as api from '../../../api'
import { useI18n } from '../../../i18n'
import type { LibraryDialogProps } from '../library/libraryAction'

/** Copies the files of a repository into the library, showing each step and what changed. */
export function SyncDialog({ repository, state, onClose }: LibraryDialogProps & { repository: api.Repository }) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState<api.SyncProgress | null>(null)
  const [summary, setSummary] = useState<api.SyncSummary | null>(null)
  const running = useRef<AbortController | null>(null)
  useEffect(() => () => running.current?.abort(), [])

  // Closing the dialog stops a running synchronisation; files already saved are kept.
  const close = () => { running.current?.abort(); onClose() }

  async function synchronise() {
    const controller = new AbortController()
    running.current = controller
    setBusy(true); setError(''); setSummary(null); setProgress({ stage: 'listing', completed: 0, total: 0 })
    try {
      setSummary(await api.syncRepository(repository.id, setProgress, controller.signal))
    } catch (e) { if (!controller.signal.aborted) setError(api.errorMessage(e)) }
    finally {
      if (!controller.signal.aborted) { setBusy(false); setProgress(null) }
      await state.refresh()
    }
  }

  return <Dialog title={t.repositoryDialog.syncTitle(repository.repository)} description={t.repositoryDialog.syncDescription(repository.branch, api.repositoryStatus(repository))} onClose={close}>
    <p className="text-sm leading-6 text-muted">{t.repositoryDialog.syncText}</p>
    {progress && <SyncStep progress={progress} />}
    {summary && <p role="status" className="mt-4 text-sm leading-6">{t.repositoryDialog.summary(summary.commit.slice(0, 7), summary.added, summary.updated, summary.removed, summary.unchanged, summary.skipped)}</p>}
    {!busy && !summary && repository.lastError && !error && <div className="mt-4"><Notice>{t.repositoryDialog.lastAttempt(repository.lastError)}</Notice></div>}
    {error && <div className="mt-4"><Notice>{error}</Notice></div>}
    <DialogFooter><Button variant="secondary" onClick={close}>{busy ? t.repositoryDialog.stop : t.common.close}</Button>{!summary && <Button busy={busy} onClick={() => void synchronise()}>{t.repositoryDialog.syncNow}</Button>}</DialogFooter>
  </Dialog>
}

function SyncStep({ progress }: { progress: api.SyncProgress }) {
  const { t } = useI18n()
  return <p role="status" className="mt-4 break-words text-sm leading-6">{progress.stage === 'listing' ? t.repositoryDialog.listing : t.repositoryDialog.fetching(Math.min(progress.completed + 1, progress.total), progress.total)}{progress.path && <><br /><span className="text-xs text-muted">{progress.path}</span></>}</p>
}
