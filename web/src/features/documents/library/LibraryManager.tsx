import { RepositoryDialog } from '../repository/RepositoryDialog'
import { ItemActions } from './ItemActions'
import { ItemDialog } from './ItemDialog'
import { libraryItem } from './libraryAction'
import type { LibraryDialogProps } from './libraryAction'
import { MoveDialog } from './MoveDialog'
import { NameDialog } from './NameDialog'
import { RemovalDialog } from './RemovalDialog'
import { ShareDialog } from './ShareDialog'

/** Shows the panel or dialog of the action in progress. */
export function LibraryManager({ onAdd, onOpenWiki, ...dialog }: LibraryDialogProps & {
  onAdd: (id: number | null) => void; onOpenWiki?: (folderId: number) => void
}) {
  switch (dialog.action.kind) {
    case 'folder':
    case 'document': return <ItemActions {...dialog} onAdd={onAdd} onOpenWiki={onOpenWiki} />
    case 'create':
    case 'rename': return <NameDialog {...dialog} />
    case 'move': return <MoveDialog {...dialog} />
    case 'share': return <ShareDialog {...dialog} />
    case 'delete':
    case 'leave':
    case 'stop': return <RemovalDialog {...dialog} />
    default: {
      const item = libraryItem(dialog.action, dialog.state)
      return item.missing ? <ItemDialog item={item} onDismiss={dialog.onClose} /> : <RepositoryDialog {...dialog} />
    }
  }
}
