import { useCallback, useEffect, useRef, useState } from 'react'
import type { UIEvent } from 'react'
import { BookOpenTextIcon, ChatCircleTextIcon, FileTextIcon, FilesIcon, MagnifyingGlassIcon, PlusCircleIcon } from '@phosphor-icons/react'
import { Brand } from '../../components/Brand'
import { Mascot } from '../../components/Mascot'
import { SiteInformationLinks } from '../../components/SiteFooter'
import { Button, Dialog, IconButton } from '../../components/ui'
import { FolderSelect } from '../../components/FolderSelect'
import { useI18n } from '../../i18n'
import { Chat } from '../chat/Chat'
import { AddSources } from '../documents/AddSources'
import { DocumentReader } from '../documents/DocumentReader'
import { LibraryManager, LibraryTree } from '../documents/Library'
import type { LibraryAction } from '../documents/Library'
import { useLibrary } from '../documents/useLibrary'
import { Explore } from './Explore'
import { OptionsMenu } from './OptionsMenu'
import { WikiHome } from '../wiki/WikiHome'
import { AdminPanel } from '../admin/AdminPanel'
import { googleLinkUrl } from '../../api'
import type { AccountType, Doc } from '../../api'

export function Workspace({ onLogout, googleEnabled = false, googleLinked = false, accountType }: { onLogout: () => void; googleEnabled?: boolean; googleLinked?: boolean; accountType?: AccountType | null }) {
  const { t } = useI18n()
  const library = useLibrary()
  const [view, setView] = useState<'chat' | 'explore' | 'wiki' | 'document' | 'sources' | 'admin'>('chat')
  const previousView = useRef<'chat' | 'explore' | 'wiki' | 'sources'>('chat')
  // The view that opened the Add sources page, where its Back button returns.
  const sourcesReturn = useRef<'chat' | 'explore' | 'wiki'>('chat')
  const [sourcesOpened, setSourcesOpened] = useState(false)
  // The view whose scroll hid the brand bar: switching to another view brings the bar back.
  const [compactView, setCompactView] = useState<typeof view | null>(null)
  const compact = compactView === view
  const toggledAt = useRef(0)
  const recheck = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(recheck.current), [])
  const [exploreOpened, setExploreOpened] = useState(false)
  const [wikiOpened, setWikiOpened] = useState(false)
  const [panel, setPanel] = useState<'documents' | 'information' | null>(null)
  const [action, setAction] = useState<LibraryAction | null>(null)
  const [selectedId, setSelectedId] = useState<number | null>(() => {
    const value = Number(new URLSearchParams(window.location.search).get('folder'))
    return Number.isSafeInteger(value) && value > 0 ? value : null
  })
  const [scopeId, setScopeId] = useState<number | null>(null)
  const [readingDocumentId, setReadingDocumentId] = useState<number | null>(null)
  const [addFolderId, setAddFolderId] = useState<number | null>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const scope = library.folders.find(f => f.id === scopeId)
  const effectiveScopeId = scope?.id
  const scopeLabel = scope?.path ?? t.workspace.allSources
  const scopedFolderIds = new Set<number>()
  if (scope) {
    scopedFolderIds.add(scope.id)
    let changed = true
    while (changed) {
      changed = false
      for (const folder of library.folders) if (folder.parentId !== null && scopedFolderIds.has(folder.parentId) && !scopedFolderIds.has(folder.id)) { scopedFolderIds.add(folder.id); changed = true }
    }
  }
  const documents = scope ? library.documents.filter(d => d.folderId != null && scopedFolderIds.has(d.folderId)) : library.documents
  // Documents stored for reading only have no passages, so they cannot feed answers or Explore.
  const searchable = documents.filter(d => d.indexed !== false)
  const scopeUnavailable = scopeId !== null && !scope
  function rememberFocus() {
    if (action) return
    const active = document.activeElement
    returnFocus.current = active instanceof HTMLElement && !active.closest('dialog') ? active : document.querySelector<HTMLElement>('[data-open-documents]')
  }
  const restoreFocus = useCallback(() => {
    window.requestAnimationFrame(() => {
      const target = returnFocus.current
      if (target?.isConnected) target.focus()
    })
  }, [])
  const readingDocument = library.documents.find(document => document.id === readingDocumentId)
  const closeDocument = useCallback(() => {
    setReadingDocumentId(null)
    setView(current => current === 'document' ? previousView.current : current)
    restoreFocus()
  }, [restoreFocus])
  // A deleted, moved-out or revoked document closes its page.
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- the library is refreshed from the server; a document that left it closes its page
    if (readingDocumentId !== null && !library.loading && !readingDocument) closeDocument()
  }, [readingDocument, readingDocumentId, library.loading, closeDocument])
  function add(id: number | null) {
    if (view === 'chat' || view === 'explore' || view === 'wiki') sourcesReturn.current = view
    setAddFolderId(id); setAction(null); setPanel(null); setSourcesOpened(true); setView('sources')
  }
  function manage(next: LibraryAction) {
    // A second press on the button that opened the actions menu closes it.
    if (next.anchor && next.anchor === action?.anchor) { setAction(null); return }
    rememberFocus(); setPanel(null); setAction(next)
  }
  function open(document: Doc) {
    rememberFocus()
    if (view !== 'document' && view !== 'admin') previousView.current = view
    setReadingDocumentId(document.id)
    setView('document')
    setPanel(null)
  }
  function openDocumentById(id: number) {
    const found = library.documents.find(document => document.id === id)
    if (found) open(found)
    return !!found
  }
  function openWiki(folderId: number) {
    setScopeId(folderId); setWikiOpened(true); setView('wiki'); setPanel(null); setAction(null)
  }
  const tree = (inDialog: boolean) => <LibraryTree state={library} selectedId={selectedId} openAction={action} titled={!inDialog} onSelect={setSelectedId} onAction={manage} onAdd={add} onOpen={open} />
  const researchKey = `${effectiveScopeId ?? 'all'}:${library.resetCount}:${scopeUnavailable}`
  // On phones the brand bar shows only while the view is scrolled to its top; the view tabs and source picker stay docked.
  function followScroll(event: UIEvent<HTMLElement>) {
    if (!window.matchMedia('(max-width: 1023px)').matches) return
    const target = event.target as HTMLElement
    const shownView = view
    const settle = () => {
      const top = target.scrollTop ?? 0
      // A gap between the two thresholds keeps the bar from flickering around the top.
      const next = top <= 8 ? false : top > 24 ? true : null
      if (next === null) return
      // Resizing the viewport moves the scroll position by itself: wait for the bar to finish animating, then look again.
      const wait = 350 - (Date.now() - toggledAt.current)
      window.clearTimeout(recheck.current)
      if (wait > 0) { recheck.current = window.setTimeout(settle, wait); return }
      setCompactView(current => {
        if ((current === shownView) === next) return current
        toggledAt.current = Date.now()
        return next ? shownView : null
      })
    }
    settle()
  }
  return <div onScrollCapture={followScroll} className="grid h-dvh min-h-0 grid-cols-1 grid-rows-[auto_minmax(0,1fr)] overflow-hidden lg:grid-cols-[18rem_minmax(0,1fr)]">
    <a href="#research" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-canvas focus:p-3">{t.workspace.skip}</a>
    <header className={`flex min-h-20 flex-wrap items-center justify-between gap-x-1 border-b border-line px-3 py-2 transition-[max-height,opacity,padding] duration-200 motion-reduce:transition-none sm:px-5 lg:border-r lg:border-b-0 lg:bg-subtle/35 lg:px-4 lg:pt-5 lg:pb-6 ${compact ? 'max-lg:pointer-events-none max-lg:max-h-0 max-lg:min-h-0 max-lg:overflow-hidden max-lg:border-b-0 max-lg:p-0 max-lg:opacity-0' : 'max-lg:max-h-28'}`}>
      <Brand />
      <div className="flex items-center">
        <IconButton label={t.workspace.openDocuments} data-open-documents className="lg:hidden" onClick={() => setPanel('documents')}><FilesIcon size={22} /></IconButton>
        <OptionsMenu onHelp={() => { rememberFocus(); setPanel('information') }} onLogout={onLogout} onAdmin={accountType === 'admin' ? () => { setView('admin'); setPanel(null) } : undefined} />
      </div>
    </header>
    <aside className="hidden min-h-0 flex-col border-r border-line bg-subtle/35 lg:row-start-2 lg:flex" aria-label={t.workspace.knowledgeBase}><div className="min-h-0 flex-1 overflow-y-auto px-4">{tree(false)}</div></aside>
    <main id="research" className="flex min-h-0 min-w-0 flex-col lg:col-start-2 lg:row-span-2 lg:row-start-1">
      <nav aria-label={t.workspace.researchViews} className="flex items-center gap-1 border-b border-line px-3 py-2 sm:gap-2 sm:px-10">
        <Button variant={view === 'chat' ? 'primary' : 'ghost'} className="px-3 whitespace-nowrap md:px-4" aria-label={t.workspace.conversation} title={t.workspace.conversation} aria-pressed={view === 'chat'} onClick={() => setView('chat')}><ChatCircleTextIcon size={18} aria-hidden /><span className="hidden md:inline">{t.workspace.conversation}</span></Button>
        <Button variant={view === 'explore' ? 'primary' : 'ghost'} className="px-3 whitespace-nowrap md:px-4" aria-label={t.workspace.explore} title={t.workspace.explore} aria-pressed={view === 'explore'} onClick={() => { setExploreOpened(true); setView('explore') }}><MagnifyingGlassIcon size={18} aria-hidden /><span className="hidden md:inline">{t.workspace.explore}</span></Button>
        <Button variant={view === 'wiki' ? 'primary' : 'ghost'} className="px-3 whitespace-nowrap md:px-4" aria-label={t.workspace.wiki} title={t.workspace.wiki} aria-pressed={view === 'wiki'} onClick={() => { setWikiOpened(true); setView('wiki') }}><BookOpenTextIcon size={18} aria-hidden /><span className="hidden md:inline">{t.workspace.wiki}</span></Button>
        {readingDocument && <Button variant={view === 'document' ? 'primary' : 'ghost'} className="px-3 whitespace-nowrap md:px-4" aria-label={t.workspace.document} title={t.workspace.document} aria-pressed={view === 'document'} onClick={() => setView('document')}><FileTextIcon size={18} aria-hidden /><span className="hidden md:inline">{t.workspace.document}</span></Button>}
        {sourcesOpened && <Button variant={view === 'sources' ? 'primary' : 'ghost'} className="px-3 whitespace-nowrap md:px-4" aria-label={t.sources.title} title={t.sources.title} aria-pressed={view === 'sources'} onClick={() => add(addFolderId)}><PlusCircleIcon size={18} aria-hidden /><span className="hidden md:inline">{t.sources.title}</span></Button>}
        {view !== 'document' && view !== 'sources' && view !== 'admin' && <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2 sm:ml-2"><label htmlFor="source-scope" className="hidden text-xs font-medium text-muted lg:block">{t.workspace.sources}</label><FolderSelect id="source-scope" label={t.workspace.sources} className="min-w-0 flex-1 sm:max-w-md" value={scopeId} folders={library.folders} disabled={library.loading || !!library.error} rootLabel={t.workspace.allSources} rootDescription={t.workspace.allSourcesDescription} onValueChange={setScopeId} /></div>}
      </nav>
      {view === 'admin' && accountType === 'admin' && <AdminPanel />}
      {view === 'document' && readingDocument && <div className="flex min-h-0 flex-1 animate-enter flex-col"><DocumentReader key={readingDocument.id} document={readingDocument} onClose={closeDocument} /></div>}
      {/* Kept mounted once opened, so switching views neither cancels an upload nor empties the list. */}
      {sourcesOpened && <div className={view === 'sources' ? 'flex min-h-0 flex-1 animate-enter flex-col' : 'hidden'}>
        <AddSources library={library} folderId={addFolderId} onFolderChange={setAddFolderId} onBack={() => setView(sourcesReturn.current)}
          onConnect={parentId => manage({ kind: 'connect', parentId })} onOpen={open} />
      </div>}
      {view !== 'document' && view !== 'sources' && view !== 'admin' && scopeUnavailable && <p role="status" className="border-b border-line px-5 py-2 text-xs leading-5 text-muted sm:px-10">{t.workspace.accessChanged}</p>}
      {scopeUnavailable ? <p role="status" className={view === 'document' || view === 'sources' || view === 'admin' ? 'hidden' : 'p-5 text-sm text-muted'}>{t.workspace.folderRemoved}</p> : <>
        <div className={view === 'chat' ? 'flex min-h-0 flex-1 animate-enter flex-col' : 'hidden'}><Chat key={researchKey} documentCount={searchable.length} documentsReady={!library.loading && !library.error} onAdd={() => add(scope?.canWrite ? scope.id : null)} folderId={effectiveScopeId} libraryRevision={library.revision} scopeLabel={scopeLabel} /></div>
        {exploreOpened && !library.error && !library.loading && <div className={view === 'explore' ? 'flex min-h-0 flex-1 animate-enter flex-col' : 'hidden'}><Explore key={researchKey} documents={searchable} folderId={effectiveScopeId} scopeLabel={scopeLabel} /></div>}
        {wikiOpened && !library.error && !library.loading && <div className={view === 'wiki' ? 'flex min-h-0 flex-1 animate-enter flex-col' : 'hidden'}>
          {scope ? <WikiHome key={scope.id} folder={scope} onOpenDocument={openDocumentById} /> : <div className="flex flex-1 flex-col items-center justify-center gap-5 p-5 text-center sm:px-10"><Mascot scene="read" className="w-36 sm:w-44" /><p role="status" className="max-w-sm text-sm leading-6 text-muted">{t.workspace.chooseFolderForWiki}</p></div>}
        </div>}
      </>}
    </main>
    {panel === 'information' && <Dialog title={t.workspace.aboutHelpTitle} onClose={() => setPanel(null)}><nav aria-label={t.footer.siteInformation} className="flex flex-col gap-1"><SiteInformationLinks className="flex min-h-11 items-center rounded-control px-3 py-2 text-sm underline decoration-line underline-offset-4 hover:bg-subtle hover:text-accent" /></nav>{googleEnabled && !googleLinked && <a href={googleLinkUrl()} className="mt-4 flex min-h-11 items-center border-t border-line px-3 pt-4 text-sm underline underline-offset-4">{t.workspace.associateGoogle}</a>}</Dialog>}
    {panel === 'documents' && <Dialog title={t.workspace.libraryTitle} description={t.workspace.libraryDescription} onClose={() => setPanel(null)}>{tree(true)}</Dialog>}
    {action && <LibraryManager key={`${action.kind}:${action.folder?.id ?? action.document?.id ?? action.parentId ?? ''}`} action={action} state={library} onAction={manage} onClose={() => { setAction(null); restoreFocus() }} onAdd={add} onOpenWiki={openWiki} />}
  </div>
}
