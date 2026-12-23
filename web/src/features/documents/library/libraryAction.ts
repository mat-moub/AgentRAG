import type { Doc, Folder } from '../../../api'
import type { LibraryState } from '../useLibrary'

export type LibraryAction = {
  kind: 'folder' | 'document' | 'create' | 'rename' | 'move' | 'share' | 'delete' | 'leave' | 'stop' | 'connect' | 'sync' | 'token' | 'disconnect'
  folder?: Folder
  document?: Doc
  parentId?: number | null
  /** The button that opened the actions; the menu stands beside it on large screens. */
  anchor?: HTMLElement
}

/** What an action is about, as the library holds it now. */
export interface LibraryItem {
  folder?: Folder
  document?: Doc
  title: string
  /** True when the folder or document left the library since the action was opened. */
  missing: boolean
}

export function libraryItem(action: LibraryAction, state: LibraryState): LibraryItem {
  const folder = state.folders.find(f => f.id === action.folder?.id)
  const document = state.documents.find(d => d.id === action.document?.id)
  return { folder, document, title: folder?.name ?? document?.title ?? '', missing: (!!action.folder && !folder) || (!!action.document && !document) }
}

/** What every dialog of the library receives. */
export interface LibraryDialogProps {
  action: LibraryAction; state: LibraryState; onAction: (action: LibraryAction) => void; onClose: () => void
}
