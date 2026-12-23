import type { ComponentProps } from 'react'
import { Button, Dialog, DialogFooter } from '../../../components/ui'
import { useI18n } from '../../../i18n'
import type { LibraryItem } from './libraryAction'

/**
 * A dialog about a folder or a document. While the item is missing from the library it says so; the dialog itself stays
 * mounted, so what was typed and the last error are still there if the item comes back with the next refresh.
 */
export function ItemDialog({ item, onDismiss, title = '', onClose = onDismiss, children, ...dialog }: Partial<ComponentProps<typeof Dialog>> & {
  item: LibraryItem
  /** Closes the dialog of a missing item, even while an operation runs. */
  onDismiss: () => void
}) {
  const { t } = useI18n()
  if (item.missing) return <Dialog title={t.library.itemUnavailable} onClose={onDismiss}><p className="text-sm leading-6 text-muted">{t.library.itemRemoved}</p><DialogFooter><Button onClick={onDismiss}>{t.common.close}</Button></DialogFooter></Dialog>
  return <Dialog title={title} onClose={onClose} {...dialog}>{children}</Dialog>
}
