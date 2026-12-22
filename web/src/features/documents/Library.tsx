import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowBendUpRightIcon, ArrowClockwiseIcon, BookOpenTextIcon, CaretRightIcon, CheckIcon, CircleNotchIcon, DotsThreeIcon, FileTextIcon, FolderIcon, FolderPlusIcon, GitBranchIcon, KeyIcon, LinkIcon, PencilSimpleIcon, PlusIcon, SignOutIcon, TrashIcon, UserIcon, UsersIcon, WarningCircleIcon } from '@phosphor-icons/react'
import { Button, Dialog, DialogFooter, Field, IconButton, Notice, Select } from '../../components/ui'
import * as api from '../../api'
import { useI18n } from '../../i18n'
import { ActionsPanel } from './ActionsPanel'
import type { ItemAction } from './ActionsPanel'
import { FolderPicker } from './FolderPicker'
import { ScanNotes } from './ScanNotes'
import type { LibraryState } from './useLibrary'
import { RepositoryDialog } from './RepositoryDialog'

export type LibraryAction = {
  kind: 'folder' | 'document' | 'create' | 'rename' | 'move' | 'share' | 'delete' | 'leave' | 'stop' | 'connect' | 'sync' | 'token' | 'disconnect'
  folder?: api.Folder
  document?: api.Doc
  parentId?: number | null
  /** The button that opened the actions; the menu stands beside it on large screens. */
  anchor?: HTMLElement
}

/** `openAction` marks the row whose actions are open; `titled` is false where the surrounding dialog already shows the title. */
export function LibraryTree({ state, selectedId, openAction, titled = true, onSelect, onAction, onAdd, onOpen }: {
  state: LibraryState; openAction?: LibraryAction | null; titled?: boolean; selectedId: number | null; onSelect: (id: number | null) => void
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
    const actionsOpen = openAction?.kind === 'document' && openAction.document?.id === document.id
    return <li key={`document-${document.id}`}>
      <div className={`flex min-w-0 items-center rounded-control ${actionsOpen ? 'bg-primary/8' : ''}`} style={{ paddingLeft: `${Math.min(depth, 3) * 12}px` }}>
        <button type="button" className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-control px-1 text-left text-sm hover:bg-subtle" title={`${document.title} · ${indexing ?? (document.indexed === false ? t.library.notIndexed : t.common.passages(document.chunks))}`} onClick={() => onOpen(document)}>
          <FileTextIcon size={18} className="shrink-0 text-muted" aria-hidden /><span className="min-w-0 truncate">{document.title}</span>
          {api.inProgress(document) && <CircleNotchIcon size={14} className="shrink-0 text-accent motion-safe:animate-spin" role="img" aria-label={indexing} />}
          {document.indexingStatus === 'failed' && <WarningCircleIcon size={14} weight="fill" className="shrink-0 text-danger" role="img" aria-label={indexing} />}
        </button>
        <IconButton label={t.library.actionsFor(document.title)} aria-haspopup="dialog" aria-expanded={actionsOpen} onClick={event => onAction({ kind: 'document', document, anchor: event.currentTarget })}><DotsThreeIcon size={21} /></IconButton>
      </div>
    </li>
  }
  function folderRow(folder: api.Folder, depth: number): React.ReactNode {
    const open = expanded.has(folder.id) || ancestors.has(folder.id)
    const children = state.folders.filter(f => f.parentId === folder.id)
    const documents = state.documents.filter(d => d.folderId === folder.id)
    const actionsOpen = openAction?.kind === 'folder' && openAction.folder?.id === folder.id
    return <li key={`folder-${folder.id}`}>
      <div className={`library-folder-row flex min-w-0 items-center rounded-control ${selectedId === folder.id || actionsOpen ? 'bg-primary/8 text-ink' : ''}`} style={{ paddingLeft: `${Math.min(depth, 3) * 12}px` }}>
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
        <IconButton label={t.library.actionsFor(folder.name)} className="hover:bg-transparent hover:text-accent" aria-haspopup="dialog" aria-expanded={actionsOpen} onClick={event => onAction({ kind: 'folder', folder, anchor: event.currentTarget })}><DotsThreeIcon size={21} /></IconButton>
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
    <div className="flex items-center justify-between gap-1 pb-3">{titled && <h2 className="text-sm font-semibold">{t.library.title}</h2>}<div className={`flex ${titled ? '' : '-ml-3'}`}><IconButton label={t.library.refresh} disabled={state.loading} onClick={() => void state.refresh()}><ArrowClockwiseIcon size={17} /></IconButton><IconButton label={t.library.connectRepository} disabled={state.loading || !!state.error} onClick={() => onAction({ kind: 'connect', parentId: selected?.canWrite ? selected.id : null })}><GitBranchIcon size={19} /></IconButton><IconButton label={t.library.createFolder} disabled={state.loading || !!state.error} onClick={() => onAction({ kind: 'create', parentId: selected?.canWrite ? selected.id : null })}><FolderPlusIcon size={19} /></IconButton></div></div>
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
  const change = (kind: LibraryAction['kind']) => onAction({ ...action, kind, anchor: undefined })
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
  if ((action.folder && !folder) || (action.document && !document)) return <Dialog title={t.library.itemUnavailable} onClose={onClose}><p className="text-sm leading-6 text-muted">{t.library.itemRemoved}</p><DialogFooter><Button onClick={onClose}>{t.common.close}</Button></DialogFooter></Dialog>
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
  if (action.kind === 'folder' || action.kind === 'document') {
    const copyLink = (folderId: number) => {
      const url = new URL(window.location.href); url.search = ''; url.searchParams.set('folder', String(folderId))
      navigator.clipboard.writeText(url.toString()).then(() => setCopied(true)).catch(() => setError(t.library.copyFailed))
    }
    const wikiOffered = folder && onOpenWiki && wiki !== undefined && (wiki ? wiki.canRefresh : folder.canWrite)
    const groups: (ItemAction | false | undefined)[][] = [
      repository?.canSync ? [
        { key: 'sync', icon: <ArrowClockwiseIcon size={20} aria-hidden />, label: t.library.synchronise, onClick: () => change('sync') },
        { key: 'token', icon: <KeyIcon size={20} aria-hidden />, label: t.library.replaceToken, onClick: () => change('token') },
        { key: 'disconnect', icon: <GitBranchIcon size={20} aria-hidden />, label: t.library.disconnect, onClick: () => change('disconnect') },
      ] : [],
      [
        folder?.canWrite && { key: 'add', icon: <PlusIcon size={20} aria-hidden />, label: t.library.addDocument, onClick: () => onAdd(folder.id), featured: true },
        folder?.canWrite && { key: 'create', icon: <FolderPlusIcon size={20} aria-hidden />, label: t.library.createSubfolder, onClick: () => onAction({ kind: 'create', parentId: folder.id }) },
        wikiOffered && { key: 'wiki', icon: <BookOpenTextIcon size={20} aria-hidden />, label: wiki ? t.library.refreshWiki : t.library.createWiki, onClick: () => void refreshWiki(), busy },
      ],
      [
        folder?.canManage && { key: 'share', icon: <UsersIcon size={20} aria-hidden />, label: inherited ? t.library.manageInherited : t.library.share, onClick: () => inherited ? onAction({ kind: 'share', folder: state.folders.find(f => f.id === folder.shareRootId)! }) : change('share'), featured: true },
        folder && { key: 'link', icon: copied ? <CheckIcon size={20} aria-hidden /> : <LinkIcon size={20} aria-hidden />, label: t.library.copyLink, onClick: () => copyLink(folder.id), featured: true },
      ],
      [
        canEdit && { key: 'rename', icon: <PencilSimpleIcon size={20} aria-hidden />, label: t.library.rename, onClick: () => change('rename') },
        canEdit && { key: 'move', icon: <ArrowBendUpRightIcon size={20} aria-hidden />, label: t.library.moveTo, onClick: () => change('move') },
        folder && !folder.canManage && folder.shareRootId === folder.id && { key: 'leave', icon: <SignOutIcon size={20} aria-hidden />, label: t.library.leaveShared, onClick: () => change('leave') },
        canEdit && { key: 'delete', icon: <TrashIcon size={20} aria-hidden />, label: folder ? t.library.deleteFolder : t.library.deleteDocument, onClick: () => change('delete'), danger: true },
      ],
    ]
    const details = <div className="mb-3 space-y-2 text-[13px] leading-5 break-words text-muted">
      <p>{folder ? t.library.folderSummary(folder.role === 'owner' ? t.common.owner : folder.role === 'write' ? t.common.writeAccess : t.common.readAccess, folder.documentCount, folder.folderCount) : `${document?.indexed === false ? t.library.notIndexedReading : t.common.passages(document?.chunks ?? 0)}${document?.addedBy ? t.library.addedBy(document.addedBy) : ''}`}{inherited && <><br />{t.library.inheritedAll(folder?.shareRootName ?? '')}</>}</p>
      {document && document.indexingStatus !== undefined && document.indexingStatus !== 'ready' && <>
        <p className={document.indexingStatus === 'failed' ? 'text-danger' : ''}>{api.indexingLabel(document)}{document.chunks > 0 && ` · ${t.sources.indexingProgress(document.indexedChunks ?? 0, document.chunks)}`}{document.indexingError && <><br />{document.indexingError}</>}</p>
        {document.indexingStatus === 'failed' && document.canWrite !== false && <Button variant="secondary" busy={busy} onClick={() => void run(() => api.retryIndexing(document.id))}><ArrowClockwiseIcon size={18} aria-hidden />{api.failedReading(document) ? t.sources.retryReading : t.sources.retryIndexing}</Button>}
      </>}
      {document && <ScanNotes document={document} className="" />}
      {repository && <p>{api.repositoryHostName(repository.provider)} · {repository.repository} · {t.library.branch(repository.branch)}<br />{api.repositoryStatus(repository)}{repository.lastError && <><br />{t.library.lastAttempt(repository.lastError)}</>}</p>}
    </div>
    return <ActionsPanel title={title} description={folder?.parentId != null ? folder.path : undefined} details={details}
      groups={groups.map(group => group.filter(item => !!item))} anchor={action.anchor} onClose={onClose}
      status={error ? <div className="mb-3">{errorView}</div> : copied && <p role="status" className="mb-3 text-[13px] leading-5 text-muted">{t.library.linkCopied}</p>} />
  }
  if (action.kind === 'create' || action.kind === 'rename') return <Dialog title={action.kind === 'create' ? t.library.createFolder : folder ? t.library.renameFolder : t.library.renameDocument} onClose={close} dismissible={!busy}>
    <form className="space-y-5" onSubmit={e => { e.preventDefault(); void run(() => action.kind === 'create' ? api.createFolder(name.trim(), action.parentId ?? null) : api.renameItem(kind, id, name.trim())) }}>
      <p className="break-words text-xs text-muted">{t.library.location(state.folders.find(f => f.id === (action.kind === 'create' ? action.parentId : folder?.parentId ?? document?.folderId))?.path ?? t.library.myLibraryPrivate)}</p>
      <Field label={t.library.name} autoFocus required maxLength={256} value={name} onChange={e => setName(e.target.value)} disabled={busy} />{errorView}
      <DialogFooter><Button variant="secondary" onClick={close} disabled={busy}>{t.common.cancel}</Button><Button type="submit" busy={busy} disabled={!name.trim()}>{action.kind === 'create' ? t.library.createFolder : t.library.saveName}</Button></DialogFooter>
    </form>
  </Dialog>
  if (action.kind === 'move') {
    const location = folder ? folder.parentId : document?.folderId ?? null
    const chosen = destination ? Number(destination) : null
    const moved = chosen !== location
    return <Dialog title={t.library.move(title)} onClose={close} dismissible={!busy}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); void run(() => api.moveItem(kind, id, chosen, confirmed)) }}>
        <FolderPicker label={t.library.destinationFolder} folders={destinations} value={chosen} current={location} includeRoot={owner} rootLabel={folder ? t.library.myFolders : t.library.unfiled} disabled={busy} onValueChange={next => { setDestination(next === null ? '' : String(next)); setConfirmed(false) }} />
        {moved && <p role="status" className="flex gap-3 text-sm leading-6 break-words text-muted"><UsersIcon size={20} aria-hidden className="mt-0.5 shrink-0" />{targetRoot ? t.library.accessFollows(state.folders.find(f => f.id === targetRoot)?.name) : folder && state.folders.some(f => descendant(f) && f.shareRootId === f.id) ? t.library.staysPrivate : t.library.onlyYou}</p>}
        {moved && accessChanges && <label className="flex items-start gap-3 rounded-control bg-primary/5 p-3 text-sm leading-6"><input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-accent" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} disabled={busy} />{t.library.confirmAccess}</label>}
        {errorView}<DialogFooter><Button variant="secondary" onClick={close} disabled={busy}>{t.common.cancel}</Button><Button type="submit" busy={busy} disabled={!moved || (accessChanges && !confirmed) || (!owner && !target)}>{t.library.moveHere}</Button></DialogFooter>
      </form>
    </Dialog>
  }
  if (action.kind === 'share' && folder) return <Dialog title={t.library.shareTitle(title)} description={t.library.shareDescription} onClose={close} dismissible={!busy}>
    <form className="space-y-3" onSubmit={e => { e.preventDefault(); void run(() => api.addMember(folder.id, email.trim(), role), true) }}>
      <Field label={t.library.memberEmail} type="email" autoFocus required value={email} onChange={e => setEmail(e.target.value)} disabled={busy} />
      <div className="flex flex-col gap-3 sm:flex-row">
        <fieldset disabled={busy} className="grid min-w-0 flex-1 grid-cols-2 gap-0.5 rounded-control bg-subtle p-0.5"><legend className="sr-only">{t.library.access}</legend>
          {(['read', 'write'] as const).map(value => <label key={value} className={`flex min-h-11 items-center justify-center rounded-[0.25rem] px-3 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${role === value ? 'bg-surface font-semibold shadow-[0_0_0_1px_var(--color-line)]' : 'cursor-pointer font-medium text-muted hover:text-ink'}`}><input type="radio" name="share-role" className="sr-only" checked={role === value} onChange={() => setRole(value)} />{value === 'read' ? t.library.read : t.library.write}</label>)}
        </fieldset>
        <Button type="submit" className="min-h-12" busy={busy} disabled={!email.trim() || membersLoading}>{t.library.giveAccess}</Button>
      </div>
      <p className="text-[13px] leading-5 text-muted">{role === 'read' ? t.library.readDescription : t.library.writeDescription}</p>
    </form>
    <section className="mt-6" aria-label={t.library.members}><h3 className="pb-1 text-sm font-semibold">{t.library.peopleWithAccess}</h3>
      <div className="flex min-h-14 items-center gap-3 text-sm"><MemberBadge><UserIcon size={18} /></MemberBadge>{t.library.youOwner}</div>
      {membersLoading ? <p role="status" className="py-2 text-sm text-muted">{t.library.loadingMembers}</p> : members.map(member => <div key={member.userId} className="flex min-h-14 items-center gap-3">
        <MemberBadge>{initials(member.email)}</MemberBadge><span className="min-w-0 flex-1 truncate text-sm" title={member.email}>{member.email}</span>
        <Select compact className="w-auto shrink-0 [&>button]:min-h-11" label={t.library.accessFor(member.email)} value={member.role} disabled={busy}
          onValueChange={next => void run(() => next === 'remove' ? api.removeMember(folder.id, member.userId) : api.changeMember(folder.id, member.userId, next), true)}
          options={[{ value: 'read', label: t.library.read }, { value: 'write', label: t.library.write }, { value: 'remove', label: t.library.remove, icon: <TrashIcon size={18} /> }]} />
      </div>)}</section>
    {error && <div className="mt-4">{errorView}</div>}
    {members.length > 0 && <DialogFooter className="sm:justify-start sm:px-3 sm:py-2"><Button variant="dangerGhost" disabled={busy} onClick={() => change('stop')}>{t.library.stopSharing}</Button></DialogFooter>}
  </Dialog>
  const leaving = action.kind === 'leave'
  const stopping = action.kind === 'stop'
  const losses = folder && !leaving && !stopping ? [
    folder.documentCount > 0 && { icon: <FileTextIcon size={20} aria-hidden />, text: t.library.deleteDocuments(folder.documentCount) },
    folder.folderCount > 0 && { icon: <FolderIcon size={20} aria-hidden />, text: t.library.deleteSubfolders(folder.folderCount) },
    (!!folder.shareRootId || state.folders.some(f => descendant(f) && f.shareRootId === f.id)) && { icon: <UsersIcon size={20} aria-hidden />, text: t.library.deleteAccess },
  ].filter(item => !!item) : []
  const explanation = leaving ? t.library.leaveText : stopping ? t.library.stopText
    : !folder ? t.library.deleteDocumentText : losses.length ? t.library.deleteIntro : t.library.deleteEmptyFolder
  return <Dialog title={leaving ? t.library.leaveTitle(title) : stopping ? t.library.stopTitle(title) : t.library.deleteTitle(title)} description={explanation} onClose={close} dismissible={!busy}>
    {losses.length > 0 && <ul className="divide-y divide-line">{losses.map(item => <li key={item.text} className="flex min-h-11 items-center gap-3 py-2 text-[15px] [&_svg]:shrink-0 [&_svg]:text-danger">{item.icon}{item.text}</li>)}</ul>}
    {errorView && <div className="mt-4">{errorView}</div>}<DialogFooter><Button variant="secondary" onClick={close} disabled={busy}>{t.common.cancel}</Button><Button variant="danger" busy={busy} onClick={() => void run(() => leaving ? api.leaveFolder(id) : stopping ? api.stopSharing(id) : folder ? api.deleteFolder(id) : api.deleteDoc(id))}>{leaving ? t.library.leaveFolder : stopping ? t.library.stopSharing : t.library.deletePermanently}</Button></DialogFooter>
  </Dialog>
}

/** "camille.durand@…" gives CD. */
function initials(email: string) {
  return email.split('@')[0].split(/[._+-]+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join('')
}

function MemberBadge({ children }: { children: ReactNode }) {
  return <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-subtle text-xs font-semibold">{children}</span>
}
