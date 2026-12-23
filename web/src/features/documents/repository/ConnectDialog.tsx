import { useState } from 'react'
import { Button, Dialog, DialogFooter, Field, Notice } from '../../../components/ui'
import * as api from '../../../api'
import type { Folder } from '../../../api'
import { useI18n } from '../../../i18n'
import type { LibraryDialogProps } from '../library/libraryAction'
import { useOperation } from '../library/useOperation'

/** Connects a repository into a new folder, then offers its first synchronisation. */
export function ConnectDialog({ action, state, onAction, onClose }: LibraryDialogProps) {
  const { t } = useI18n()
  const { busy, error, attempt, close } = useOperation(state, onClose)
  const [name, setName] = useState('')
  const [branch, setBranch] = useState('')
  const [token, setToken] = useState('')
  const host = api.repositoryHostOf(name)
  const tokenHint = (host === 'azuredevops' ? t.repositoryDialog.tokenAzure
    : host === 'github' ? t.repositoryDialog.tokenGitHub
      : t.repositoryDialog.tokenAny) + t.repositoryDialog.tokenStored

  const connect = () => void attempt(async () => {
    const created = await api.connectRepository(name.trim(), token.trim(), branch.trim(), action.parentId ?? null)
    await state.refresh()
    onAction({ kind: 'sync', folder: { id: created.folderId } as Folder })
  })

  return <Dialog title={t.repositoryDialog.connectTitle} description={t.repositoryDialog.connectDescription} onClose={close} dismissible={!busy}>
    <form className="space-y-5" onSubmit={e => { e.preventDefault(); connect() }}>
      <p className="break-words text-xs text-muted">{t.library.location(state.folders.find(f => f.id === action.parentId)?.path ?? t.library.myLibraryPrivate)}</p>
      <Field label={t.repositoryDialog.address} hint={t.repositoryDialog.addressHint} autoFocus required maxLength={500} value={name} onChange={e => setName(e.target.value)} disabled={busy} />
      <Field label={t.repositoryDialog.branch} hint={t.repositoryDialog.branchHint} maxLength={255} value={branch} onChange={e => setBranch(e.target.value)} disabled={busy} />
      <Field label={t.repositoryDialog.token} hint={tokenHint} type="password" autoComplete="off" required maxLength={500} value={token} onChange={e => setToken(e.target.value)} disabled={busy} />
      {error && <Notice>{error}</Notice>}
      <DialogFooter><Button variant="secondary" onClick={close} disabled={busy}>{t.common.cancel}</Button><Button type="submit" busy={busy} disabled={!name.trim() || !token.trim()}>{t.repositoryDialog.connect}</Button></DialogFooter>
    </form>
  </Dialog>
}
