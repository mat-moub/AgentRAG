import { useEffect, useState } from 'react'
import { ArrowBendUpRightIcon, ArrowClockwiseIcon, CheckIcon, FolderPlusIcon, GitBranchIcon, GraphIcon, KeyIcon, LinkIcon, PencilSimpleIcon, PlusIcon, SignOutIcon, TrashIcon, UsersIcon } from '@phosphor-icons/react'
import { Notice } from '../../../components/ui'
import * as api from '../../../api'
import { useI18n } from '../../../i18n'
import { ActionsPanel } from '../../../components/ActionsPanel'
import type { ItemAction } from '../../../components/ActionsPanel'
import { ItemDetails } from './ItemDetails'
import { ItemDialog } from './ItemDialog'
import { libraryItem } from './libraryAction'
import type { LibraryAction, LibraryDialogProps } from './libraryAction'
import { useOperation } from './useOperation'

/** The wiki of a folder: null without one, undefined while it is not known. */
function useFolderWiki(folderId: number | undefined) {
  const [wiki, setWiki] = useState<api.Wiki | null | undefined>(undefined)
  useEffect(() => {
    if (!folderId) return
    const controller = new AbortController()
    api.listWikis(controller.signal)
      .then(wikis => { if (!controller.signal.aborted) setWiki(Array.isArray(wikis) ? wikis.find(w => w.folderId === folderId) ?? null : null) })
      .catch(() => { /* The wiki entry is simply not offered. */ })
    return () => controller.abort()
  }, [folderId])
  return wiki
}

/** What can be done with a folder or a document. */
export function ItemActions({ action, state, onAction, onClose, onAdd, onOpenWiki }: LibraryDialogProps & {
  onAdd: (id: number | null) => void; onOpenWiki?: (folderId: number) => void
}) {
  const { t } = useI18n()
  const item = libraryItem(action, state)
  const { folder, document } = item
  const { busy, error, setError, attempt, run } = useOperation(state, onClose)
  const [copied, setCopied] = useState(false)
  const wiki = useFolderWiki(onOpenWiki ? folder?.id : undefined)
  const repository = state.repositories?.find(r => r.folderId === folder?.id)
  const canEdit = folder ? folder.canEdit : document?.canWrite !== false
  const change = (kind: LibraryAction['kind']) => onAction({ ...action, kind, anchor: undefined })

  function copyLink(folderId: number) {
    const url = new URL(window.location.href); url.search = ''; url.searchParams.set('folder', String(folderId))
    navigator.clipboard.writeText(url.toString()).then(() => setCopied(true)).catch(() => setError(t.library.copyFailed))
  }
  const refreshWiki = (folderId: number) => attempt(async () => {
    // Without a wiki, the wiki view explains what one is for and offers to create it.
    if (wiki) {
      try { await api.startWikiRun(wiki.id, 'incremental') }
      catch (e) { if (api.errorStatus(e) !== 409) throw e } // Already refreshing: just show it.
    }
    onClose(); onOpenWiki?.(folderId)
  })

  const repositoryActions = (): ItemAction[] => [
    { key: 'sync', icon: <ArrowClockwiseIcon size={20} aria-hidden />, label: t.library.synchronise, onClick: () => change('sync') },
    { key: 'token', icon: <KeyIcon size={20} aria-hidden />, label: t.library.replaceToken, onClick: () => change('token') },
    { key: 'disconnect', icon: <GitBranchIcon size={20} aria-hidden />, label: t.library.disconnect, onClick: () => change('disconnect') },
  ]
  function contentActions(target: api.Folder): (ItemAction | false)[] {
    const wikiOffered = wiki !== undefined && (wiki ? wiki.canRefresh : target.canWrite)
    return [
      target.canWrite && { key: 'add', icon: <PlusIcon size={20} aria-hidden />, label: t.library.addDocument, onClick: () => onAdd(target.id), featured: true },
      target.canWrite && { key: 'create', icon: <FolderPlusIcon size={20} aria-hidden />, label: t.library.createSubfolder, onClick: () => onAction({ kind: 'create', parentId: target.id }) },
      wikiOffered && { key: 'wiki', icon: <GraphIcon size={20} aria-hidden />, label: wiki ? t.library.refreshWiki : t.library.createWiki, onClick: () => void refreshWiki(target.id), busy },
    ]
  }
  function sharingActions(target: api.Folder): (ItemAction | false)[] {
    // Members of an inherited share are managed on the folder that is shared.
    const inherited = target.shareRootId !== null && target.shareRootId !== target.id
    const manage = () => inherited ? onAction({ kind: 'share', folder: state.folders.find(f => f.id === target.shareRootId)! }) : change('share')
    return [
      target.canManage && { key: 'share', icon: <UsersIcon size={20} aria-hidden />, label: inherited ? t.library.manageInherited : t.library.share, onClick: manage, featured: true },
      { key: 'link', icon: copied ? <CheckIcon size={20} aria-hidden /> : <LinkIcon size={20} aria-hidden />, label: t.library.copyLink, onClick: () => copyLink(target.id), featured: true },
    ]
  }
  const editActions = (): (ItemAction | false | undefined)[] => [
    canEdit && { key: 'rename', icon: <PencilSimpleIcon size={20} aria-hidden />, label: t.library.rename, onClick: () => change('rename') },
    canEdit && { key: 'move', icon: <ArrowBendUpRightIcon size={20} aria-hidden />, label: t.library.moveTo, onClick: () => change('move') },
    folder && !folder.canManage && folder.shareRootId === folder.id && { key: 'leave', icon: <SignOutIcon size={20} aria-hidden />, label: t.library.leaveShared, onClick: () => change('leave') },
    canEdit && { key: 'delete', icon: <TrashIcon size={20} aria-hidden />, label: folder ? t.library.deleteFolder : t.library.deleteDocument, onClick: () => change('delete'), danger: true },
  ]

  if (item.missing) return <ItemDialog item={item} onDismiss={onClose} />
  const groups = [repository?.canSync ? repositoryActions() : [], folder ? contentActions(folder) : [], folder ? sharingActions(folder) : [], editActions()]
  return <ActionsPanel title={item.title} description={folder?.parentId != null ? folder.path : undefined}
    details={<ItemDetails folder={folder} document={document} repository={repository} busy={busy} onRetry={id => void run(() => api.retryIndexing(id))} />}
    groups={groups.map(group => group.filter(entry => !!entry))} anchor={action.anchor} onClose={onClose}
    status={error ? <div className="mb-3"><Notice>{error}</Notice></div> : copied && <p role="status" className="mb-3 text-[13px] leading-5 text-muted">{t.library.linkCopied}</p>} />
}
