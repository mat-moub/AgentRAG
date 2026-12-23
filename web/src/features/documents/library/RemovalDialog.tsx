import type { ReactNode } from 'react'
import { FileTextIcon, FolderIcon, UsersIcon } from '@phosphor-icons/react'
import { Button, DialogFooter, Notice } from '../../../components/ui'
import * as api from '../../../api'
import { useI18n } from '../../../i18n'
import { subtreeIds } from './folderTree'
import { ItemDialog } from './ItemDialog'
import { libraryItem } from './libraryAction'
import type { LibraryDialogProps } from './libraryAction'
import { useOperation } from './useOperation'

/** Confirms what cannot be undone: deleting an item, leaving a shared folder or ending its sharing. */
export function RemovalDialog({ action, state, onClose }: LibraryDialogProps) {
  const { t } = useI18n()
  const item = libraryItem(action, state)
  const { busy, error, run, close } = useOperation(state, onClose)
  const losses = useLosses(action.kind === 'delete' ? item.folder : undefined, state.folders)
  const removal = removalOf()

  function removalOf(): { title: string; explanation: string; confirm: string; remove: () => Promise<unknown> } {
    const { folder, document, title } = item
    if (folder && action.kind === 'leave') return { title: t.library.leaveTitle(title), explanation: t.library.leaveText, confirm: t.library.leaveFolder, remove: () => api.leaveFolder(folder.id) }
    if (folder && action.kind === 'stop') return { title: t.library.stopTitle(title), explanation: t.library.stopText, confirm: t.library.stopSharing, remove: () => api.stopSharing(folder.id) }
    const confirm = t.library.deletePermanently
    if (!folder) return { title: t.library.deleteTitle(title), explanation: t.library.deleteDocumentText, confirm, remove: () => api.deleteDoc(document!.id) }
    return { title: t.library.deleteTitle(title), explanation: losses.length ? t.library.deleteIntro : t.library.deleteEmptyFolder, confirm, remove: () => api.deleteFolder(folder.id) }
  }

  return <ItemDialog item={item} title={removal.title} description={removal.explanation} onClose={close} onDismiss={onClose} dismissible={!busy}>
    {losses.length > 0 && <ul className="divide-y divide-line">{losses.map(loss => <li key={loss.text} className="flex min-h-11 items-center gap-3 py-2 text-[15px] [&_svg]:shrink-0 [&_svg]:text-danger">{loss.icon}{loss.text}</li>)}</ul>}
    {error && <div className="mt-4"><Notice>{error}</Notice></div>}<DialogFooter><Button variant="secondary" onClick={close} disabled={busy}>{t.common.cancel}</Button><Button variant="danger" busy={busy} onClick={() => void run(removal.remove)}>{removal.confirm}</Button></DialogFooter>
  </ItemDialog>
}

/** What disappears with a folder: its documents, its subfolders and the access given to other people. */
function useLosses(folder: api.Folder | undefined, folders: api.Folder[]): { icon: ReactNode; text: string }[] {
  const { t } = useI18n()
  if (!folder) return []
  const inside = subtreeIds(folders, folder.id)
  const shared = !!folder.shareRootId || folders.some(f => inside.has(f.id) && f.shareRootId === f.id)
  return [
    folder.documentCount > 0 && { icon: <FileTextIcon size={20} aria-hidden />, text: t.library.deleteDocuments(folder.documentCount) },
    folder.folderCount > 0 && { icon: <FolderIcon size={20} aria-hidden />, text: t.library.deleteSubfolders(folder.folderCount) },
    shared && { icon: <UsersIcon size={20} aria-hidden />, text: t.library.deleteAccess },
  ].filter(loss => !!loss)
}
