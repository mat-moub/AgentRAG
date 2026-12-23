import { useCallback, useEffect, useRef, useState } from 'react'
import { FilesIcon } from '@phosphor-icons/react'
import { Brand } from '../../components/Brand'
import { SiteInformationLinks } from '../../components/SiteFooter'
import { Dialog, IconButton } from '../../components/ui'
import { useI18n } from '../../i18n'
import { AddSources } from '../documents/AddSources'
import { DocumentReader } from '../documents/DocumentReader'
import { LibraryManager } from '../documents/library/LibraryManager'
import { LibraryTree } from '../documents/library/LibraryTree'
import type { LibraryAction } from '../documents/library/libraryAction'
import { useLibrary } from '../documents/useLibrary'
import { OptionsMenu } from './OptionsMenu'
import { useCompactBar } from './useCompactBar'
import { useFocusReturn } from './useFocusReturn'
import { isSearchView } from './views'
import type { SearchView, View } from './views'
import { Pane, WorkspaceMain } from './WorkspaceMain'
import { googleLinkUrl } from '../../api'
import type { AccountType, Doc } from '../../api'

/** The folder named by the address, as in a link copied from its actions. */
function linkedFolderId() {
  const value = Number(new URLSearchParams(window.location.search).get('folder'))
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

export function Workspace({ onLogout, googleEnabled = false, googleLinked = false, accountType }: { onLogout: () => void; googleEnabled?: boolean; googleLinked?: boolean; accountType?: AccountType | null }) {
  const { t } = useI18n()
  const library = useLibrary()
  const [view, setView] = useState<View>('chat')
  // The view a document was opened from, and the one that opened the Add sources page: where closing them returns.
  const previousView = useRef<SearchView | 'sources'>('chat')
  const sourcesReturn = useRef<SearchView>('chat')
  const [opened, setOpened] = useState({ explore: false, wiki: false, sources: false })
  const { compact, followScroll } = useCompactBar(view)
  const { rememberFocus, restoreFocus } = useFocusReturn()
  const [panel, setPanel] = useState<'documents' | 'information' | null>(null)
  const [action, setAction] = useState<LibraryAction | null>(null)
  const [selectedId, setSelectedId] = useState(linkedFolderId)
  const [scopeId, setScopeId] = useState<number | null>(null)
  const [readingDocumentId, setReadingDocumentId] = useState<number | null>(null)
  const [addFolderId, setAddFolderId] = useState<number | null>(null)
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
  function show(next: View) {
    if (next === 'sources') { add(addFolderId); return }
    if (next === 'explore' || next === 'wiki') setOpened(current => ({ ...current, [next]: true }))
    setView(next)
  }
  function add(id: number | null) {
    if (isSearchView(view)) sourcesReturn.current = view
    setAddFolderId(id); setAction(null); setPanel(null); setOpened(current => ({ ...current, sources: true })); setView('sources')
  }
  function manage(next: LibraryAction) {
    // A second press on the button that opened the actions menu closes it.
    if (next.anchor && next.anchor === action?.anchor) { setAction(null); return }
    if (!action) rememberFocus()
    setPanel(null); setAction(next)
  }
  function open(document: Doc) {
    if (!action) rememberFocus()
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
    setScopeId(folderId); show('wiki'); setPanel(null); setAction(null)
  }
  function openHelp() {
    if (!action) rememberFocus()
    setPanel('information')
  }
  const tree = (inDialog: boolean) => <LibraryTree state={library} selectedId={selectedId} openAction={action} titled={!inDialog} onSelect={setSelectedId} onAction={manage} onAdd={add} onOpen={open} />
  return <div onScrollCapture={followScroll} className="grid h-dvh min-h-0 grid-cols-1 grid-rows-[auto_minmax(0,1fr)] overflow-hidden lg:grid-cols-[18rem_minmax(0,1fr)]">
    <a href="#research" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-canvas focus:p-3">{t.workspace.skip}</a>
    <header className={`flex min-h-20 flex-wrap items-center justify-between gap-x-1 border-b border-line px-3 py-2 transition-[max-height,opacity,padding] duration-200 motion-reduce:transition-none sm:px-5 lg:border-r lg:border-b-0 lg:bg-subtle/35 lg:px-4 lg:pt-5 lg:pb-6 ${compact ? 'max-lg:pointer-events-none max-lg:max-h-0 max-lg:min-h-0 max-lg:overflow-hidden max-lg:border-b-0 max-lg:p-0 max-lg:opacity-0' : 'max-lg:max-h-28'}`}>
      <Brand />
      <div className="flex items-center">
        <IconButton label={t.workspace.openDocuments} data-open-documents className="lg:hidden" onClick={() => setPanel('documents')}><FilesIcon size={22} /></IconButton>
        <OptionsMenu onHelp={openHelp} onLogout={onLogout} onAdmin={accountType === 'admin' ? () => { setView('admin'); setPanel(null) } : undefined} />
      </div>
    </header>
    <aside className="hidden min-h-0 flex-col border-r border-line bg-subtle/35 lg:row-start-2 lg:flex" aria-label={t.workspace.knowledgeBase}><div className="min-h-0 flex-1 overflow-y-auto px-4">{tree(false)}</div></aside>
    <WorkspaceMain library={library} view={view} opened={opened} scopeId={scopeId} documentOpened={!!readingDocument} sourcesOpened={opened.sources} accountType={accountType}
      onShow={show} onScope={setScopeId} onAdd={add} onOpenDocument={openDocumentById}>
      {view === 'document' && readingDocument && <div className="flex min-h-0 flex-1 animate-enter flex-col"><DocumentReader key={readingDocument.id} document={readingDocument} onClose={closeDocument} /></div>}
      {/* Kept mounted once opened, so switching views neither cancels an upload nor empties the list. */}
      {opened.sources && <Pane shown={view === 'sources'}>
        <AddSources library={library} folderId={addFolderId} onFolderChange={setAddFolderId} onBack={() => setView(sourcesReturn.current)}
          onConnect={parentId => manage({ kind: 'connect', parentId })} onOpen={open} />
      </Pane>}
    </WorkspaceMain>
    {panel === 'information' && <InformationDialog offerGoogle={googleEnabled && !googleLinked} onClose={() => setPanel(null)} />}
    {panel === 'documents' && <Dialog title={t.workspace.libraryTitle} description={t.workspace.libraryDescription} onClose={() => setPanel(null)}>{tree(true)}</Dialog>}
    {action && <LibraryManager key={`${action.kind}:${action.folder?.id ?? action.document?.id ?? action.parentId ?? ''}`} action={action} state={library} onAction={manage} onClose={() => { setAction(null); restoreFocus() }} onAdd={add} onOpenWiki={openWiki} />}
  </div>
}

function InformationDialog({ offerGoogle, onClose }: { offerGoogle: boolean; onClose: () => void }) {
  const { t } = useI18n()
  return <Dialog title={t.workspace.aboutHelpTitle} onClose={onClose}><nav aria-label={t.footer.siteInformation} className="flex flex-col gap-1"><SiteInformationLinks className="flex min-h-11 items-center rounded-control px-3 py-2 text-sm underline decoration-line underline-offset-4 hover:bg-subtle hover:text-accent" /></nav>{offerGoogle && <a href={googleLinkUrl()} className="mt-4 flex min-h-11 items-center border-t border-line px-3 pt-4 text-sm underline underline-offset-4">{t.workspace.associateGoogle}</a>}</Dialog>
}
