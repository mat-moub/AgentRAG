import { useState } from 'react'
import { UsersIcon } from '@phosphor-icons/react'
import { Button, DialogFooter, Notice } from '../../../components/ui'
import * as api from '../../../api'
import { useI18n } from '../../../i18n'
import { FolderPicker } from '../FolderPicker'
import { subtreeIds } from './folderTree'
import { ItemDialog } from './ItemDialog'
import { libraryItem } from './libraryAction'
import type { LibraryDialogProps } from './libraryAction'
import { useOperation } from './useOperation'

/** Where an item may go, and who has access to it there. The server applies the same rules. */
function moveRules(folders: api.Folder[], folder: api.Folder | undefined, location: number | null, chosen: number | null) {
  const source = folder ?? folders.find(f => f.id === location)
  const owner = !source || source.role === 'owner'
  const sourceRoot = source?.shareRootId ?? null
  const target = folders.find(f => f.id === chosen)
  // A folder that is itself shared keeps its members wherever it goes; anything else takes those of its new place.
  const targetRoot = folder && folder.shareRootId === folder.id ? folder.id : target?.shareRootId ?? null
  const own = subtreeIds(folders, folder?.id)
  return {
    owner, target, targetRoot,
    accessChanges: sourceRoot !== targetRoot,
    destinations: folders.filter(f => f.canWrite && !own.has(f.id) && (owner ? f.role === 'owner' : f.shareRootId === sourceRoot)),
    sharedInside: !!folder && folders.some(f => own.has(f.id) && f.shareRootId === f.id),
  }
}

/** Moves a folder or document, with a confirmation when other people gain or lose access to it. */
export function MoveDialog({ action, state, onClose }: LibraryDialogProps) {
  const { t } = useI18n()
  const item = libraryItem(action, state)
  const { folder, document } = item
  const { busy, error, run, close } = useOperation(state, onClose)
  const location = folder ? folder.parentId : document?.folderId ?? null
  const [chosen, setChosen] = useState(location)
  const [confirmed, setConfirmed] = useState(false)
  const { owner, target, targetRoot, accessChanges, destinations, sharedInside } = moveRules(state.folders, folder, location, chosen)
  const moved = chosen !== location
  const access = targetRoot ? t.library.accessFollows(state.folders.find(f => f.id === targetRoot)?.name) : sharedInside ? t.library.staysPrivate : t.library.onlyYou
  const move = () => folder ? api.moveItem('folders', folder.id, chosen, confirmed) : api.moveItem('documents', document!.id, chosen, confirmed)
  return <ItemDialog item={item} title={t.library.move(item.title)} onClose={close} onDismiss={onClose} dismissible={!busy}>
    <form className="space-y-4" onSubmit={e => { e.preventDefault(); void run(move) }}>
      <FolderPicker label={t.library.destinationFolder} folders={destinations} value={chosen} current={location} includeRoot={owner} rootLabel={folder ? t.library.myFolders : t.library.unfiled} disabled={busy} onValueChange={next => { setChosen(next); setConfirmed(false) }} />
      {moved && <p role="status" className="flex gap-3 text-sm leading-6 break-words text-muted"><UsersIcon size={20} aria-hidden className="mt-0.5 shrink-0" />{access}</p>}
      {moved && accessChanges && <label className="flex items-start gap-3 rounded-control bg-primary/5 p-3 text-sm leading-6"><input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-accent" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} disabled={busy} />{t.library.confirmAccess}</label>}
      {error && <Notice>{error}</Notice>}<DialogFooter><Button variant="secondary" onClick={close} disabled={busy}>{t.common.cancel}</Button><Button type="submit" busy={busy} disabled={!moved || (accessChanges && !confirmed) || (!owner && !target)}>{t.library.moveHere}</Button></DialogFooter>
    </form>
  </ItemDialog>
}
