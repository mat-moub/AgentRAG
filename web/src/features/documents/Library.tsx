import { useEffect, useState } from 'react'
import { ArrowBendUpRightIcon, ArrowClockwiseIcon, BookOpenTextIcon, CaretRightIcon, CircleNotchIcon, DotsThreeIcon, FileTextIcon, FolderIcon, FolderPlusIcon, GitBranchIcon, KeyIcon, LinkIcon, PencilSimpleIcon, PlusIcon, SignOutIcon, TrashIcon, UsersIcon, WarningCircleIcon } from '@phosphor-icons/react'
import { Button, Dialog, Field, IconButton, Notice, Select } from '../../components/ui'
import { FolderSelect } from '../../components/FolderSelect'
import * as api from '../../api'
import { useI18n } from '../../i18n'
import { ScanNotes } from './ScanNotes'
import type { LibraryState } from './useLibrary'
import { RepositoryDialog } from './RepositoryDialog'

export type LibraryAction = {
  kind: 'folder' | 'document' | 'create' | 'rename' | 'move' | 'share' | 'delete' | 'leave' | 'stop' | 'connect' | 'sync' | 'token' | 'disconnect'
  folder?: api.Folder
  document?: api.Doc
  parentId?: number | null
}

export function LibraryTree({ state, selectedId, onSelect, onAction, onAdd, onOpen }: {
  state: LibraryState; selectedId: number | null; onSelect: (id: number | null) => void
  onAction: (action: LibraryAction) => void; onAdd: (id: number | null) => void; onOpen: (document: api.Doc) => void
}) {
  const { t } = useI18n()
  const roleLabel = (role: api.Folder['role']) => role === 'read' ? t.common.readAccess : role === 'write' ? t.common.writeAccess : t.common.owner
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set(selectedId ? [selectedId] : []))
  const [closing, setClosing] = useState<Set<number>>(() => new Set())
  const ancestors = new Set<number>()
  let ancestor = state.folders.find(f => f.id === selectedId)
  while (ancestor && !ancestors.has(ancestor.id)) { ancestors.add(ancestor.id); ancestor = state.folders.find(f => f.id === ancestor?.parentId) }
  function documentRow(document: api.Doc, depth: number) {
    const indexing = api.indexingLabel(document)
    return <li key={`document-${document.id}`}>
      <div className="flex min-w-0 items-center" style={{ paddingLeft: `${Math.min(depth, 3) * 12}px` }}>
        <button type="button" className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-control px-1 text-left text-sm hover:bg-subtle" title={`${document.title} · ${indexing ?? (document.indexed === false ? t.library.notIndexed : t.common.passages(document.chunks))}`} onClick={() => onOpen(document)}>
          <FileTextIcon size={18} className="shrink-0 text-muted" aria-hidden /><span className="min-w-0 truncate">{document.title}</span>
          {api.inProgress(document) && <CircleNotchIcon size={14} className="shrink-0 text-accent motion-safe:animate-spin" role="img" aria-label={indexing} />}
          {document.indexingStatus === 'failed' && <WarningCircleIcon size={14} weight="fill" className="shrink-0 text-danger" role="img" aria-label={indexing} />}
        </button>
        <IconButton label={t.library.actionsFor(document.title)} onClick={() => onAction({ kind: 'document', document })}><DotsThreeIcon size={21} /></IconButton>
      </div>
    </li>
  }
  function folderRow(folder: api.Folder, depth: number): React.ReactNode {
    const open = expanded.has(folder.id) || ancestors.has(folder.id)
    const children = state.folders.filter(f => f.parentId === folder.id)
    const documents = state.documents.filter(d => d.folderId === folder.id)
    return <li key={`folder-${folder.id}`}>
      <div className={`library-folder-row flex min-w-0 items-center rounded-control ${selectedId === folder.id ? 'bg-primary/8 text-ink' : ''}`} style={{ paddingLeft: `${Math.min(depth, 3) * 12}px` }}>
        <button type="button" className="flex min-h-11 min-w-0 flex-1 items-center gap-1.5 rounded-control text-left text-sm" aria-label={folder.name} aria-expanded={open} title={`${folder.path} · ${roleLabel(folder.role)}${folder.shareRootId ? ` · ${t.common.shared}` : ''}`} onClick={() => {
          const next = new Set(expanded)
          if (open) {
            setClosing(current => new Set(current).add(folder.id))
            next.delete(folder.id)
            if (ancestors.has(folder.id)) onSelect(null)
          } else {
            setClosing(current => { const updated = new Set(current); updated.delete(folder.id); return updated })
            next.add(folder.id)
            onSelect(folder.id)
          }
          setExpanded(next)
        }}><CaretRightIcon size={13} aria-hidden className={`shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} /><FolderIcon size={19} aria-hidden className={`shrink-0 ${selectedId === folder.id ? 'text-accent' : 'text-muted'}`} /><span className="min-w-0 truncate">{folder.name}</span>{state.repositories?.some(r => r.folderId === folder.id) && <GitBranchIcon size={14} className="shrink-0 text-muted" aria-label={t.library.gitRepository} />}{folder.shareRootId === folder.id && <UsersIcon size={14} className="shrink-0 text-muted" aria-label={t.library.sharedFolder} />}</button>
        <IconButton label={t.library.actionsFor(folder.name)} className="hover:bg-transparent hover:text-accent" onClick={() => onAction({ kind: 'folder', folder })}><DotsThreeIcon size={21} /></IconButton>
      </div>
      {(open || closing.has(folder.id)) && <ul className={`library-folder-contents${open ? '' : ' library-folder-contents-closing'}`} aria-label={t.library.contents(folder.name)} aria-hidden={!open || undefined} inert={!open} onAnimationEnd={event => {
        if (open || event.target !== event.currentTarget || event.animationName !== 'folder-hide') return
        setClosing(current => {
          const updated = new Set(current)
          const pending = [folder.id]
          while (pending.length) {
            const id = pending.pop()!
            updated.delete(id)
            pending.push(...state.folders.filter(child => child.parentId === id).map(child => child.id))
          }
          return updated
        })
      }}>{children.map(child => folderRow(child, depth + 1))}{documents.map(d => documentRow(d, depth + 1))}{children.length + documents.length === 0 && <li className="py-2 text-xs text-muted" style={{ paddingLeft: `${Math.min(depth + 1, 3) * 12 + 20}px` }}>{t.library.emptyFolder}</li>}</ul>}
    </li>
  }
  const mine = state.folders.filter(f => f.parentId === null && f.role === 'owner')
  const shared = state.folders.filter(f => f.parentId === null && f.role !== 'owner')
  const selected = state.folders.find(f => f.id === selectedId)
  return <nav aria-label={t.library.navLabel} className="pb-5">
    <div className="flex items-center justify-between gap-1 pb-3"><h2 className="text-sm font-semibold">{t.library.title}</h2><div className="flex"><IconButton label={t.library.refresh} disabled={state.loading} onClick={() => void state.refresh()}><ArrowClockwiseIcon size={17} /></IconButton><IconButton label={t.library.connectRepository} disabled={state.loading || !!state.error} onClick={() => onAction({ kind: 'connect', parentId: selected?.canWrite ? selected.id : null })}><GitBranchIcon size={19} /></IconButton><IconButton label={t.library.createFolder} disabled={state.loading || !!state.error} onClick={() => onAction({ kind: 'create', parentId: selected?.canWrite ? selected.id : null })}><FolderPlusIcon size={19} /></IconButton></div></div>
    {state.error && <Notice>{state.error}</Notice>}
    {!state.loading && !state.error && selectedId !== null && !selected && <Notice>{t.library.folderUnavailable}</Notice>}
    {state.loading ? <p role="status" className="py-4 text-sm text-muted">{t.library.loading}</p> : !state.error && <>
      <details open><summary className="flex min-h-11 cursor-pointer items-center text-[11px] font-medium tracking-widest text-muted uppercase">{t.library.myFolders} <span className="ml-2 tracking-normal">{mine.length}</span></summary><ul>{mine.map(f => folderRow(f, 0))}</ul>{!mine.length && <p className="pb-3 text-xs leading-5 text-muted">{t.library.createFolderHint}</p>}</details>
      <details open className="mt-2 border-t border-line pt-2"><summary className="min-h-11 cursor-pointer py-3 text-[11px] font-medium tracking-widest text-muted uppercase">{t.library.unfiled}</summary><ul>{state.documents.filter(d => d.folderId == null).map(d => documentRow(d, 0))}</ul>{!state.documents.some(d => d.folderId == null) && <p className="pb-3 text-xs text-muted">{t.library.noUnfiled}</p>}</details>
      <details open className="mt-2 border-t border-line pt-2"><summary className="min-h-11 cursor-pointer py-3 text-[11px] font-medium tracking-widest text-muted uppercase">{t.library.sharedWithMe} <span className="ml-1 tracking-normal">{shared.length}</span></summary><ul>{shared.map(f => folderRow(f, 0))}</ul>{!shared.length && <p className="pb-3 text-xs leading-5 text-muted">{t.library.sharedHint}</p>}</details>
    </>}
    {selected && <p className="mt-3 break-words text-xs leading-5 text-muted">{selected.canWrite ? t.library.addingTo : t.library.selectedFolder} {selected.path}<br />{selected.role !== 'owner' ? roleLabel(selected.role) : selected.shareRootId ? t.library.sharedOwner : t.library.privateOwner}{selected.shareRootId !== null && selected.shareRootId !== selected.id && <><br />{t.library.inheritedFrom(selected.shareRootName ?? '')}</>}</p>}
    <Button variant="ghost" className="mt-4 w-full justify-start rounded-none border-0 border-t border-line px-0" disabled={state.loading || !!state.error} onClick={() => onAdd(selected?.canWrite ? selected.id : null)}><PlusIcon size={19} />{selected && !selected.canWrite ? t.library.addPrivateDocument : t.library.addDocument}</Button>
  </nav>
}

export function LibraryManager({ action, state, onAction, onClose, onAdd, onOpenWiki }: {
  action: LibraryAction; state: LibraryState; onAction: (action: LibraryAction) => void
  onClose: () => void; onAdd: (id: number | null) => void; onOpenWiki?: (folderId: number) => void
}) {
  const { t } = useI18n()
  const folder = state.folders.find(f => f.id === action.folder?.id)
  const document = state.documents.find(d => d.id === action.document?.id)
  const title = folder?.name ?? document?.title ?? ''
  const [name, setName] = useState(title)
  const [destination, setDestination] = useState<string>(String(folder?.parentId ?? document?.folderId ?? ''))
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [members, setMembers] = useState<api.FolderMember[]>([])
  const [membersLoading, setMembersLoading] = useState(action.kind === 'share')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('read')
  const [wiki, setWiki] = useState<api.Wiki | null | undefined>(undefined)
  const menuFolderId = action.kind === 'folder' ? folder?.id : undefined
  useEffect(() => {
    if (!menuFolderId || !onOpenWiki) return
    const controller = new AbortController()
    api.listWikis(controller.signal)
      .then(wikis => { if (!controller.signal.aborted) setWiki(Array.isArray(wikis) ? wikis.find(w => w.folderId === menuFolderId) ?? null : null) })
      .catch(() => { /* The wiki entry is simply not offered. */ })
    return () => controller.abort()
  }, [menuFolderId, onOpenWiki])
  const sharingFolderId = action.kind === 'share' ? folder?.id : undefined
  useEffect(() => {
    if (!sharingFolderId) return
    const controller = new AbortController()
    api.listMembers(sharingFolderId, controller.signal).then(result => { if (!controller.signal.aborted) setMembers(result) }).catch(e => { if (!controller.signal.aborted) setError(api.errorMessage(e)) }).finally(() => { if (!controller.signal.aborted) setMembersLoading(false) })
    return () => controller.abort()
  }, [sharingFolderId])

  async function run(operation: () => Promise<unknown>, keepOpen = false) {
    if (busy) return
    setBusy(true); setError('')
    try {
      await operation()
      await state.refresh()
      if (keepOpen && folder) { setMembers(await api.listMembers(folder.id)); setEmail('') }
      else onClose()
    } catch (e) { setError(api.errorMessage(e)) }
    finally { setBusy(false) }
  }
  const close = () => { if (!busy) onClose() }
  const change = (kind: LibraryAction['kind']) => onAction({ ...action, kind })
  async function refreshWiki() {
    if (busy || !folder || !onOpenWiki) return
    setBusy(true); setError('')
    try {
      // Without a wiki, the wiki view explains what one is for and offers to create it.
      if (wiki) {
        try { await api.startWikiRun(wiki.id, 'incremental') }
        catch (e) { if (api.errorStatus(e) !== 409) throw e } // Already refreshing: just show it.
      }
      onClose(); onOpenWiki(folder.id)
    } catch (e) { setError(api.errorMessage(e)); setBusy(false) }
  }
  if ((action.folder && !folder) || (action.document && !document)) return <Dialog title={t.library.itemUnavailable} onClose={onClose}><p className="text-sm leading-6 text-muted">{t.library.itemRemoved}</p><Button className="mt-5" onClick={onClose}>{t.common.close}</Button></Dialog>
  if (action.kind === 'connect' || action.kind === 'sync' || action.kind === 'token' || action.kind === 'disconnect') return <RepositoryDialog action={action} state={state} onAction={onAction} onClose={onClose} />
  const repository = state.repositories?.find(r => r.folderId === folder?.id)
  const kind = folder ? 'folders' : 'documents'
  const id = folder?.id ?? document?.id ?? 0
  const source = folder ?? state.folders.find(f => f.id === document?.folderId)
  const owner = !source || source.role === 'owner'
  const sourceRoot = source?.shareRootId ?? null
  const target = state.folders.find(f => f.id === Number(destination))
  const targetRoot = folder && folder.shareRootId === folder.id ? folder.id : target?.shareRootId ?? null
  const accessChanges = sourceRoot !== targetRoot
  function descendant(candidate: api.Folder) {
    const visited = new Set<number>()
    let current: api.Folder | undefined = candidate
    while (current && !visited.has(current.id)) {
      if (current.id === folder?.id) return true
      visited.add(current.id)
      current = state.folders.find(f => f.id === current?.parentId)
    }
    return false
  }
  const destinations = state.folders.filter(f => f.canWrite && !descendant(f) && (owner ? f.role === 'owner' : f.shareRootId === sourceRoot))
  const inherited = folder?.shareRootId != null && folder.shareRootId !== folder.id
  const canEdit = folder ? folder.canEdit : document?.canWrite !== false
  const errorView = error && <Notice>{error}</Notice>
  if (action.kind === 'folder' || action.kind === 'document') return <Dialog title={title} description={folder?.path} onClose={onClose}>
    <p className="mb-4 text-sm leading-6 text-muted">{folder ? t.library.folderSummary(folder.role === 'owner' ? t.common.owner : folder.role === 'write' ? t.common.writeAccess : t.common.readAccess, folder.documentCount, folder.folderCount) : `${document?.indexed === false ? t.library.notIndexedReading : t.common.passages(document?.chunks ?? 0)}${document?.addedBy ? t.library.addedBy(document.addedBy) : ''}`}{inherited && <><br />{t.library.inheritedAll(folder?.shareRootName ?? '')}</>}</p>
    {document && document.indexingStatus !== undefined && document.indexingStatus !== 'ready' && <div className="mb-4 space-y-2">
      <p className={`text-sm leading-6 ${document.indexingStatus === 'failed' ? 'text-danger' : 'text-muted'}`}>{api.indexingLabel(document)}{document.chunks > 0 && ` · ${t.sources.indexingProgress(document.indexedChunks ?? 0, document.chunks)}`}{document.indexingError && <><br />{document.indexingError}</>}</p>
      {document.indexingStatus === 'failed' && document.canWrite !== false && <Button variant="secondary" busy={busy} onClick={() => void run(() => api.retryIndexing(document.id))}><ArrowClockwiseIcon size={18} aria-hidden />{api.failedReading(document) ? t.sources.retryReading : t.sources.retryIndexing}</Button>}
    </div>}
    {document && <ScanNotes document={document} className="mb-4 text-sm leading-6 text-muted" />}
    {repository && <p className="mb-4 break-words text-sm leading-6 text-muted">{api.repositoryHostName(repository.provider)} · {repository.repository} · {t.library.branch(repository.branch)}<br />{api.repositoryStatus(repository)}{repository.lastError && <><br />{t.library.lastAttempt(repository.lastError)}</>}</p>}
    <div className="flex flex-col gap-1">
      {repository?.canSync && <><Button variant="ghost" className="justify-start" onClick={() => change('sync')}><ArrowClockwiseIcon size={18} aria-hidden />{t.library.synchronise}</Button><Button variant="ghost" className="justify-start" onClick={() => change('token')}><KeyIcon size={18} aria-hidden />{t.library.replaceToken}</Button><Button variant="ghost" className="justify-start" onClick={() => change('disconnect')}><GitBranchIcon size={18} aria-hidden />{t.library.disconnect}</Button></>}
      {folder && onOpenWiki && wiki !== undefined && (wiki ? wiki.canRefresh : folder.canWrite) && <Button variant="ghost" className="justify-start" busy={busy} onClick={() => void refreshWiki()}><BookOpenTextIcon size={18} aria-hidden />{wiki ? t.library.refreshWiki : t.library.createWiki}</Button>}
      {folder?.canWrite && <><Button variant="ghost" className="justify-start" onClick={() => onAdd(folder.id)}><PlusIcon size={18} aria-hidden />{t.library.addDocument}</Button><Button variant="ghost" className="justify-start" onClick={() => onAction({ kind: 'create', parentId: folder.id })}><FolderPlusIcon size={18} aria-hidden />{t.library.createSubfolder}</Button></>}
      {canEdit && <><Button variant="ghost" className="justify-start" onClick={() => change('rename')}><PencilSimpleIcon size={18} aria-hidden />{t.library.rename}</Button><Button variant="ghost" className="justify-start" onClick={() => change('move')}><ArrowBendUpRightIcon size={18} aria-hidden />{t.library.moveTo}</Button></>}
      {folder?.canManage && <Button variant="ghost" className="justify-start" onClick={() => inherited ? onAction({ kind: 'share', folder: state.folders.find(f => f.id === folder.shareRootId)! }) : change('share')}><UsersIcon size={18} aria-hidden />{inherited ? t.library.manageInherited : t.library.share}</Button>}
      {folder && <Button variant="ghost" className="justify-start" onClick={() => {
        const url = new URL(window.location.href); url.search = ''; url.searchParams.set('folder', String(folder.id))
        navigator.clipboard.writeText(url.toString()).then(() => setCopied(true)).catch(() => setError(t.library.copyFailed))
      }}><LinkIcon size={18} aria-hidden />{copied ? t.library.linkCopied : t.library.copyLink}</Button>}
      {folder && !folder.canManage && folder.shareRootId === folder.id && <Button variant="ghost" className="justify-start" onClick={() => change('leave')}><SignOutIcon size={18} aria-hidden />{t.library.leaveShared}</Button>}
      {canEdit && <Button variant="danger" className="mt-3 justify-start" onClick={() => change('delete')}><TrashIcon size={18} aria-hidden />{folder ? t.library.deleteFolder : t.library.deleteDocument}</Button>}
    </div>{errorView}
  </Dialog>
  if (action.kind === 'create' || action.kind === 'rename') return <Dialog title={action.kind === 'create' ? t.library.createFolder : folder ? t.library.renameFolder : t.library.renameDocument} onClose={close} dismissible={!busy}>
    <form className="space-y-5" onSubmit={e => { e.preventDefault(); void run(() => action.kind === 'create' ? api.createFolder(name.trim(), action.parentId ?? null) : api.renameItem(kind, id, name.trim())) }}>
      <p className="break-words text-xs text-muted">{t.library.location(state.folders.find(f => f.id === (action.kind === 'create' ? action.parentId : folder?.parentId ?? document?.folderId))?.path ?? t.library.myLibraryPrivate)}</p>
      <Field label={t.library.name} autoFocus required maxLength={256} value={name} onChange={e => setName(e.target.value)} disabled={busy} />{errorView}
      <div className="flex justify-end gap-2"><Button variant="secondary" onClick={close} disabled={busy}>{t.common.cancel}</Button><Button type="submit" busy={busy} disabled={!name.trim()}>{action.kind === 'create' ? t.library.createFolder : t.library.saveName}</Button></div>
    </form>
  </Dialog>
  if (action.kind === 'move') return <Dialog title={t.library.move(title)} onClose={close} dismissible={!busy}>
    <form className="space-y-5" onSubmit={e => { e.preventDefault(); void run(() => api.moveItem(kind, id, destination ? Number(destination) : null, confirmed)) }}>
      <div className="space-y-2"><label htmlFor="move-destination" className="block text-sm font-medium">{t.library.destinationFolder}</label><FolderSelect autoFocus id="move-destination" label={t.library.destinationFolder} value={destination === '' ? null : Number(destination)} folders={destinations} includeRoot={owner} rootLabel={folder ? t.library.myFolders : t.library.unfiled} disabled={busy} onValueChange={next => { setDestination(next === null ? '' : String(next)); setConfirmed(false) }} /></div>
      <p className="break-words text-sm leading-6 text-muted">{t.library.destination(target?.path ?? t.library.myLibrary)}<br />{targetRoot ? t.library.accessFollows(state.folders.find(f => f.id === targetRoot)?.name) : folder && state.folders.some(f => descendant(f) && f.shareRootId === f.id) ? t.library.staysPrivate : t.library.onlyYou}</p>
      {accessChanges && <label className="flex items-start gap-3 rounded-control bg-primary/5 p-3 text-sm leading-6"><input type="checkbox" className="mt-1.5 size-4 shrink-0 accent-accent" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} disabled={busy} />{t.library.confirmAccess}</label>}
      {errorView}<div className="flex justify-end gap-2"><Button variant="secondary" onClick={close} disabled={busy}>{t.common.cancel}</Button><Button type="submit" busy={busy} disabled={(accessChanges && !confirmed) || (!owner && !target)}>{t.library.moveHere}</Button></div>
    </form>
  </Dialog>
  if (action.kind === 'share' && folder) return <Dialog title={t.library.shareTitle(title)} description={t.library.shareDescription} onClose={close} dismissible={!busy}>
    <form className="space-y-4" onSubmit={e => { e.preventDefault(); void run(() => api.addMember(folder.id, email.trim(), role), true) }}>
      <Field label={t.library.memberEmail} type="email" autoFocus required value={email} onChange={e => setEmail(e.target.value)} disabled={busy} />
      <div className="flex flex-wrap items-end gap-3"><div className="min-w-0 flex-1 space-y-2"><label htmlFor="share-role" className="block text-sm font-medium">{t.library.access}</label><Select id="share-role" label={t.library.access} value={role} onValueChange={setRole} disabled={busy} options={[{ value: 'read', label: t.library.read, description: t.library.readDescription }, { value: 'write', label: t.library.write, description: t.library.writeDescription }]} /></div><Button type="submit" busy={busy} disabled={!email.trim() || membersLoading}>{t.library.giveAccess}</Button></div>
      <p className="text-xs leading-5 text-muted">{t.library.roleHelp}</p>
    </form>
    <section className="mt-6 border-t border-line pt-4" aria-label={t.library.members}><h3 className="text-sm font-semibold">{t.library.peopleWithAccess}</h3><p className="py-3 text-sm text-muted">{t.library.youOwner}</p>{membersLoading ? <p role="status" className="text-sm text-muted">{t.library.loadingMembers}</p> : members.map(member => <div key={member.userId} className="flex flex-wrap items-center gap-2 border-t border-line py-3"><span className="min-w-0 flex-1 break-words text-sm">{member.email}</span><Select className="w-24" label={t.library.accessFor(member.email)} value={member.role} disabled={busy} onValueChange={next => void run(() => api.changeMember(folder.id, member.userId, next), true)} options={[{ value: 'read', label: t.library.read }, { value: 'write', label: t.library.write }]} /><Button variant="ghost" className="px-2 text-xs" disabled={busy} onClick={() => void run(() => api.removeMember(folder.id, member.userId), true)}>{t.library.remove}</Button></div>)}</section>
    {members.length > 0 && <Button variant="danger" className="mt-4" disabled={busy} onClick={() => change('stop')}>{t.library.stopSharing}</Button>}{error && <div className="mt-4">{errorView}</div>}
  </Dialog>
  const leaving = action.kind === 'leave'
  const stopping = action.kind === 'stop'
  return <Dialog title={leaving ? t.library.leaveTitle(title) : stopping ? t.library.stopTitle(title) : t.library.deleteTitle(title)} onClose={close} dismissible={!busy}>
    <p className="mb-5 text-sm leading-6 text-muted">{leaving ? t.library.leaveText : stopping ? t.library.stopText : folder ? t.library.deleteFolderText(folder.folderCount, folder.documentCount, !!folder.shareRootId || state.folders.some(f => descendant(f) && f.shareRootId === f.id)) : t.library.deleteDocumentText}</p>
    {errorView}<div className="mt-5 flex justify-end gap-2"><Button variant="secondary" onClick={close} disabled={busy}>{t.common.cancel}</Button><Button variant="danger" busy={busy} onClick={() => void run(() => leaving ? api.leaveFolder(id) : stopping ? api.stopSharing(id) : folder ? api.deleteFolder(id) : api.deleteDoc(id))}>{leaving ? t.library.leaveFolder : stopping ? t.library.stopSharing : t.library.deletePermanently}</Button></div>
  </Dialog>
}
