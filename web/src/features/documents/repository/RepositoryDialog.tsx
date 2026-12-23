import { Button, Dialog, DialogFooter } from '../../../components/ui'
import { useI18n } from '../../../i18n'
import type { LibraryDialogProps } from '../library/libraryAction'
import { ConnectDialog } from './ConnectDialog'
import { DisconnectDialog } from './DisconnectDialog'
import { SyncDialog } from './SyncDialog'
import { TokenDialog } from './TokenDialog'

/** Connect, synchronise or disconnect a Git repository (GitHub, Azure DevOps) whose files are mirrored into a library folder. */
export function RepositoryDialog(dialog: LibraryDialogProps) {
  const { action, state, onClose } = dialog
  if (action.kind === 'connect') return <ConnectDialog {...dialog} />
  const repository = state.repositories?.find(r => r.folderId === action.folder?.id)
  if (!repository) return <UnavailableDialog onClose={onClose} />
  switch (action.kind) {
    case 'disconnect': return <DisconnectDialog {...dialog} repository={repository} />
    case 'token': return <TokenDialog {...dialog} repository={repository} />
    default: return <SyncDialog {...dialog} repository={repository} />
  }
}

function UnavailableDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n()
  return <Dialog title={t.repositoryDialog.unavailableTitle} onClose={onClose}><p className="text-sm leading-6 text-muted">{t.repositoryDialog.unavailableText}</p><DialogFooter><Button onClick={onClose}>{t.common.close}</Button></DialogFooter></Dialog>
}
