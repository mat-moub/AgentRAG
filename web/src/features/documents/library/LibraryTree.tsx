import { useState } from 'react'
import { ArrowClockwiseIcon, CaretRightIcon, CircleNotchIcon, DotsThreeIcon, FileTextIcon, FolderIcon, FolderPlusIcon, GitBranchIcon, PlusIcon, UsersIcon, WarningCircleIcon } from '@phosphor-icons/react'
import { Button, IconButton, Notice } from '../../../components/ui'
import * as api from '../../../api'
import { useI18n } from '../../../i18n'
import type { LibraryState } from '../useLibrary'
import { folderAndAncestors, subtreeIds } from './folderTree'
import type { LibraryAction } from './libraryAction'
import { useRoleLabel } from './useRoleLabel'

/** What every row of the tree needs, whatever its depth. */
interface Tree {
  state: LibraryState; selectedId: number | null; openAction?: LibraryAction | null
  onAction: (action: LibraryAction) => void; onOpen: (document: api.Doc) => void
  open: (folder: api.Folder) => boolean
  /** True while the contents of a folder just closed are still on screen, folding away. */
  closing: (folder: api.Folder) => boolean
  toggle: (folder: api.Folder) => void
  closed: (folder: api.Folder) => void
}

/** Which folders are open. The selected folder and those above it always are. */
function useOpenFolders(folders: api.Folder[], selectedId: number | null, onSelect: (id: number | null) => void): Pick<Tree, 'open' | 'closing' | 'toggle' | 'closed'> {
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set(selectedId ? [selectedId] : []))
  const [closing, setClosing] = useState<Set<number>>(() => new Set())
  const ancestors = new Set(folderAndAncestors(folders, selectedId).map(folder => folder.id))
  const open = (folder: api.Folder) => expanded.has(folder.id) || ancestors.has(folder.id)
  return {
    open,
    closing: folder => closing.has(folder.id),
    toggle: folder => {
      const next = new Set(expanded)
      if (open(folder)) {
        setClosing(current => new Set(current).add(folder.id))
        next.delete(folder.id)
        if (ancestors.has(folder.id)) onSelect(null)
      } else {
        setClosing(current => { const updated = new Set(current); updated.delete(folder.id); return updated })
        next.add(folder.id)
        onSelect(folder.id)
      }
      setExpanded(next)
    },
    closed: folder => {
      const inside = subtreeIds(folders, folder.id)
      setClosing(current => new Set([...current].filter(id => !inside.has(id))))
    },
  }
}

function DocumentRow({ document, depth, tree }: { document: api.Doc; depth: number; tree: Tree }) {
  const { t } = useI18n()
  const indexing = api.indexingLabel(document)
  const actionsOpen = tree.openAction?.kind === 'document' && tree.openAction.document?.id === document.id
  return <li>
    <div className={`flex min-w-0 items-center rounded-control ${actionsOpen ? 'bg-primary/8' : ''}`} style={{ paddingLeft: `${Math.min(depth, 3) * 12}px` }}>
      <button type="button" className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-control px-1 text-left text-sm hover:bg-subtle" title={`${document.title} · ${indexing ?? (document.indexed === false ? t.library.notIndexed : t.common.passages(document.chunks))}`} onClick={() => tree.onOpen(document)}>
        <FileTextIcon size={18} className="shrink-0 text-muted" aria-hidden /><span className="min-w-0 truncate">{document.title}</span>
        {api.inProgress(document) && <CircleNotchIcon size={14} className="shrink-0 text-accent motion-safe:animate-spin" role="img" aria-label={indexing} />}
        {document.indexingStatus === 'failed' && <WarningCircleIcon size={14} weight="fill" className="shrink-0 text-danger" role="img" aria-label={indexing} />}
      </button>
      <IconButton label={t.library.actionsFor(document.title)} aria-haspopup="dialog" aria-expanded={actionsOpen} onClick={event => tree.onAction({ kind: 'document', document, anchor: event.currentTarget })}><DotsThreeIcon size={21} /></IconButton>
    </div>
  </li>
}

function FolderRow({ folder, depth, tree }: { folder: api.Folder; depth: number; tree: Tree }) {
  const { t } = useI18n()
  const roleLabel = useRoleLabel()
  const open = tree.open(folder)
  const selected = tree.selectedId === folder.id
  const shared = folder.shareRootId === folder.id
  const connected = tree.state.repositories?.some(r => r.folderId === folder.id)
  const children = tree.state.folders.filter(f => f.parentId === folder.id)
  const documents = tree.state.documents.filter(d => d.folderId === folder.id)
  const actionsOpen = tree.openAction?.kind === 'folder' && tree.openAction.folder?.id === folder.id
  return <li>
    <div className={`library-folder-row flex min-w-0 items-center rounded-control ${selected || actionsOpen ? 'bg-primary/8 text-ink' : ''}`} style={{ paddingLeft: `${Math.min(depth, 3) * 12}px` }}>
      <button type="button" className="flex min-h-11 min-w-0 flex-1 items-center gap-1.5 rounded-control text-left text-sm" aria-label={folder.name} aria-expanded={open} title={`${folder.path} · ${roleLabel(folder.role)}${folder.shareRootId ? ` · ${t.common.shared}` : ''}`} onClick={() => tree.toggle(folder)}><CaretRightIcon size={13} aria-hidden className={`shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} /><FolderIcon size={19} aria-hidden className={`shrink-0 ${selected ? 'text-accent' : 'text-muted'}`} /><span className="min-w-0 truncate">{folder.name}</span>{connected && <GitBranchIcon size={14} className="shrink-0 text-muted" aria-label={t.library.gitRepository} />}{shared && <UsersIcon size={14} className="shrink-0 text-muted" aria-label={t.library.sharedFolder} />}</button>
      <IconButton label={t.library.actionsFor(folder.name)} className="hover:bg-transparent hover:text-accent" aria-haspopup="dialog" aria-expanded={actionsOpen} onClick={event => tree.onAction({ kind: 'folder', folder, anchor: event.currentTarget })}><DotsThreeIcon size={21} /></IconButton>
    </div>
    {(open || tree.closing(folder)) && <ul className={`library-folder-contents${open ? '' : ' library-folder-contents-closing'}`} aria-label={t.library.contents(folder.name)} aria-hidden={!open || undefined} inert={!open} onAnimationEnd={event => {
        if (!open && event.target === event.currentTarget && event.animationName === 'folder-hide') tree.closed(folder)
      }}>{children.map(child => <FolderRow key={`folder-${child.id}`} folder={child} depth={depth + 1} tree={tree} />)}{documents.map(d => <DocumentRow key={`document-${d.id}`} document={d} depth={depth + 1} tree={tree} />)}{children.length + documents.length === 0 && <li className="py-2 text-xs text-muted" style={{ paddingLeft: `${Math.min(depth + 1, 3) * 12 + 20}px` }}>{t.library.emptyFolder}</li>}</ul>}
  </li>
}

/** Where new items go, and who sees them there. */
function SelectedFolder({ folder }: { folder: api.Folder }) {
  const { t } = useI18n()
  const roleLabel = useRoleLabel()
  return <p className="mt-3 break-words text-xs leading-5 text-muted">{folder.canWrite ? t.library.addingTo : t.library.selectedFolder} {folder.path}<br />{folder.role !== 'owner' ? roleLabel(folder.role) : folder.shareRootId ? t.library.sharedOwner : t.library.privateOwner}{folder.shareRootId !== null && folder.shareRootId !== folder.id && <><br />{t.library.inheritedFrom(folder.shareRootName ?? '')}</>}</p>
}

/** `openAction` marks the row whose actions are open; `titled` is false where the surrounding dialog already shows the title. */
export function LibraryTree({ state, selectedId, openAction, titled = true, onSelect, onAction, onAdd, onOpen }: {
  state: LibraryState; openAction?: LibraryAction | null; titled?: boolean; selectedId: number | null; onSelect: (id: number | null) => void
  onAction: (action: LibraryAction) => void; onAdd: (id: number | null) => void; onOpen: (document: api.Doc) => void
}) {
  const { t } = useI18n()
  const tree: Tree = { state, selectedId, openAction, onAction, onOpen, ...useOpenFolders(state.folders, selectedId, onSelect) }
  const mine = state.folders.filter(f => f.parentId === null && f.role === 'owner')
  const shared = state.folders.filter(f => f.parentId === null && f.role !== 'owner')
  const selected = state.folders.find(f => f.id === selectedId)
  const unfiled = state.documents.filter(d => d.folderId == null)
  // New items go to the selected folder when the user may write there, else to the top of their own library.
  const target = selected?.canWrite ? selected.id : null
  const unavailable = state.loading || !!state.error
  const folderRow = (folder: api.Folder) => <FolderRow key={`folder-${folder.id}`} folder={folder} depth={0} tree={tree} />
  return <nav aria-label={t.library.navLabel} className="pb-5">
    <div className="flex items-center justify-between gap-1 pb-3">{titled && <h2 className="text-sm font-semibold">{t.library.title}</h2>}<div className={`flex ${titled ? '' : '-ml-3'}`}><IconButton label={t.library.refresh} disabled={state.loading} onClick={() => void state.refresh()}><ArrowClockwiseIcon size={17} /></IconButton><IconButton label={t.library.connectRepository} disabled={unavailable} onClick={() => onAction({ kind: 'connect', parentId: target })}><GitBranchIcon size={19} /></IconButton><IconButton label={t.library.createFolder} disabled={unavailable} onClick={() => onAction({ kind: 'create', parentId: target })}><FolderPlusIcon size={19} /></IconButton></div></div>
    {state.error && <Notice>{state.error}</Notice>}
    {!state.loading && !state.error && selectedId !== null && !selected && <Notice>{t.library.folderUnavailable}</Notice>}
    {state.loading ? <p role="status" className="py-4 text-sm text-muted">{t.library.loading}</p> : !state.error && <>
      <details open><summary className="flex min-h-11 cursor-pointer items-center text-[11px] font-medium tracking-widest text-muted uppercase">{t.library.myFolders} <span className="ml-2 tracking-normal">{mine.length}</span></summary><ul>{mine.map(folderRow)}</ul>{!mine.length && <p className="pb-3 text-xs leading-5 text-muted">{t.library.createFolderHint}</p>}</details>
      <details open className="mt-2 border-t border-line pt-2"><summary className="min-h-11 cursor-pointer py-3 text-[11px] font-medium tracking-widest text-muted uppercase">{t.library.unfiled}</summary><ul>{unfiled.map(d => <DocumentRow key={`document-${d.id}`} document={d} depth={0} tree={tree} />)}</ul>{!unfiled.length && <p className="pb-3 text-xs text-muted">{t.library.noUnfiled}</p>}</details>
      <details open className="mt-2 border-t border-line pt-2"><summary className="min-h-11 cursor-pointer py-3 text-[11px] font-medium tracking-widest text-muted uppercase">{t.library.sharedWithMe} <span className="ml-1 tracking-normal">{shared.length}</span></summary><ul>{shared.map(folderRow)}</ul>{!shared.length && <p className="pb-3 text-xs leading-5 text-muted">{t.library.sharedHint}</p>}</details>
    </>}
    {selected && <SelectedFolder folder={selected} />}
    <Button variant="ghost" className="mt-4 w-full justify-start rounded-none border-0 border-t border-line px-0" disabled={unavailable} onClick={() => onAdd(target)}><PlusIcon size={19} />{selected && !selected.canWrite ? t.library.addPrivateDocument : t.library.addDocument}</Button>
  </nav>
}
