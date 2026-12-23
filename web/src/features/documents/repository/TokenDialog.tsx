import { useState } from 'react'
import { Button, Dialog, DialogFooter, Field, Notice } from '../../../components/ui'
import * as api from '../../../api'
import { useI18n } from '../../../i18n'
import type { LibraryDialogProps } from '../library/libraryAction'
import { useOperation } from '../library/useOperation'

/** Replaces the access token of a repository. */
export function TokenDialog({ repository, state, onClose }: LibraryDialogProps & { repository: api.Repository }) {
  const { t } = useI18n()
  const { busy, error, run, close } = useOperation(state, onClose)
  const [token, setToken] = useState('')
  return <Dialog title={t.repositoryDialog.tokenTitle(repository.repository)} onClose={close} dismissible={!busy}>
    <form className="space-y-5" onSubmit={e => { e.preventDefault(); void run(() => api.replaceRepositoryToken(repository.id, token.trim())) }}>
      <Field label={t.repositoryDialog.newToken} hint={t.repositoryDialog.newTokenHint} type="password" autoComplete="off" autoFocus required maxLength={500} value={token} onChange={e => setToken(e.target.value)} disabled={busy} />
      {error && <Notice>{error}</Notice>}
      <DialogFooter><Button variant="secondary" onClick={close} disabled={busy}>{t.common.cancel}</Button><Button type="submit" busy={busy} disabled={!token.trim()}>{t.repositoryDialog.replace}</Button></DialogFooter>
    </form>
  </Dialog>
}
