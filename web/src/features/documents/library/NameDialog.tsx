import { useState } from 'react'
import { Button, DialogFooter, Field, Notice } from '../../../components/ui'
import * as api from '../../../api'
import { useI18n } from '../../../i18n'
import { ItemDialog } from './ItemDialog'
import { libraryItem } from './libraryAction'
import type { LibraryDialogProps } from './libraryAction'
import { useOperation } from './useOperation'

/** Names a new folder, or renames a folder or document. */
export function NameDialog({ action, state, onClose }: LibraryDialogProps) {
  const { t } = useI18n()
  const item = libraryItem(action, state)
  const { folder, document } = item
  const { busy, error, run, close } = useOperation(state, onClose)
  const [name, setName] = useState(item.title)
  const creating = action.kind === 'create'
  const parentId = creating ? action.parentId : folder?.parentId ?? document?.folderId
  const title = creating ? t.library.createFolder : folder ? t.library.renameFolder : t.library.renameDocument
  const save = () => creating ? api.createFolder(name.trim(), action.parentId ?? null)
    : folder ? api.renameItem('folders', folder.id, name.trim()) : api.renameItem('documents', document!.id, name.trim())
  return <ItemDialog item={item} title={title} onClose={close} onDismiss={onClose} dismissible={!busy}>
    <form className="space-y-5" onSubmit={e => { e.preventDefault(); void run(save) }}>
      <p className="break-words text-xs text-muted">{t.library.location(state.folders.find(f => f.id === parentId)?.path ?? t.library.myLibraryPrivate)}</p>
      <Field label={t.library.name} autoFocus required maxLength={256} value={name} onChange={e => setName(e.target.value)} disabled={busy} />{error && <Notice>{error}</Notice>}
      <DialogFooter><Button variant="secondary" onClick={close} disabled={busy}>{t.common.cancel}</Button><Button type="submit" busy={busy} disabled={!name.trim()}>{creating ? t.library.createFolder : t.library.saveName}</Button></DialogFooter>
    </form>
  </ItemDialog>
}
