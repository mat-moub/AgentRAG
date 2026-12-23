import { Button, Dialog, DialogFooter, Notice } from '../../../components/ui'
import * as api from '../../../api'
import { useI18n } from '../../../i18n'
import type { LibraryDialogProps } from '../library/libraryAction'
import { useOperation } from '../library/useOperation'

/** Disconnects a repository after a confirmation. */
export function DisconnectDialog({ repository, state, onClose }: LibraryDialogProps & { repository: api.Repository }) {
  const { t } = useI18n()
  const { busy, error, run, close } = useOperation(state, onClose)
  return <Dialog title={t.repositoryDialog.disconnectTitle(repository.repository)} onClose={close} dismissible={!busy}>
    <p className="mb-5 text-sm leading-6 text-muted">{t.repositoryDialog.disconnectText(repository.documents, api.repositoryHostName(repository.provider))}</p>
    {error && <Notice>{error}</Notice>}<DialogFooter><Button variant="secondary" onClick={close} disabled={busy}>{t.common.cancel}</Button><Button variant="danger" busy={busy} onClick={() => void run(() => api.disconnectRepository(repository.id))}>{t.repositoryDialog.disconnect}</Button></DialogFooter>
  </Dialog>
}
