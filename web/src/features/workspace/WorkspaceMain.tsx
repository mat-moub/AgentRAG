import type { ReactNode } from 'react'
import { FolderSelect } from '../../components/FolderSelect'
import { Mascot } from '../../components/Mascot'
import type { AccountType, Doc, Folder } from '../../api'
import { useI18n } from '../../i18n'
import { AdminPanel } from '../admin/AdminPanel'
import { Chat } from '../chat/Chat'
import { subtreeIds } from '../documents/library/folderTree'
import type { LibraryState } from '../documents/useLibrary'
import { WikiHome } from '../wiki/WikiHome'
import { Explore } from './Explore'
import { ViewTabs } from './ViewTabs'
import { isSearchView } from './views'
import type { View } from './views'

/** A view that stays mounted while another one is shown, so nothing it holds is lost. */
export function Pane({ shown, children }: { shown: boolean; children: ReactNode }) {
  return <div className={shown ? 'flex min-h-0 flex-1 animate-enter flex-col' : 'hidden'}>{children}</div>
}

/** The main area: the view tabs, the choice of sources, and the views that search them. `children` are the other pages. */
export function WorkspaceMain({ library, view, opened, scopeId, documentOpened, sourcesOpened, accountType, onShow, onScope, onAdd, onOpenDocument, children }: {
  library: LibraryState; view: View; scopeId: number | null; documentOpened: boolean; sourcesOpened: boolean; accountType?: AccountType | null
  /** Explore and the wiki read from the server: they are mounted the first time they are shown. */
  opened: { explore: boolean; wiki: boolean }
  onShow: (view: View) => void; onScope: (folderId: number | null) => void; onAdd: (folderId: number | null) => void; onOpenDocument: (id: number) => boolean
  children: ReactNode
}) {
  const { t } = useI18n()
  const scope = library.folders.find(f => f.id === scopeId)
  // The chosen folder was deleted, moved out or is no longer shared.
  const scopeUnavailable = scopeId !== null && !scope
  const searching = isSearchView(view)
  return <main id="research" className="flex min-h-0 min-w-0 flex-col lg:col-start-2 lg:row-span-2 lg:row-start-1">
    <ViewTabs view={view} documentOpened={documentOpened} sourcesOpened={sourcesOpened} onShow={onShow}>
      {searching && <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2 sm:ml-2"><label htmlFor="source-scope" className="hidden text-xs font-medium text-muted lg:block">{t.workspace.sources}</label><FolderSelect id="source-scope" label={t.workspace.sources} className="min-w-0 flex-1 sm:max-w-md" value={scopeId} folders={library.folders} disabled={library.loading || !!library.error} rootLabel={t.workspace.allSources} rootDescription={t.workspace.allSourcesDescription} onValueChange={onScope} /></div>}
    </ViewTabs>
    {view === 'admin' && accountType === 'admin' && <AdminPanel />}
    {children}
    {searching && scopeUnavailable && <p role="status" className="border-b border-line px-5 py-2 text-xs leading-5 text-muted sm:px-10">{t.workspace.accessChanged}</p>}
    {scopeUnavailable ? <p role="status" className={searching ? 'p-5 text-sm text-muted' : 'hidden'}>{t.workspace.folderRemoved}</p>
      : <SearchViews library={library} view={view} opened={opened} scope={scope} onAdd={onAdd} onOpenDocument={onOpenDocument} />}
  </main>
}

function SearchViews({ library, view, opened, scope, onAdd, onOpenDocument }: {
  library: LibraryState; view: View; opened: { explore: boolean; wiki: boolean }; scope?: Folder
  onAdd: (folderId: number | null) => void; onOpenDocument: (id: number) => boolean
}) {
  const { t } = useI18n()
  const documents = scope ? documentsIn(library, scope) : library.documents
  // Documents stored for reading only have no passages, so they cannot feed answers or Explore.
  const searchable = documents.filter(d => d.indexed !== false)
  const ready = !library.loading && !library.error
  const scopeLabel = scope?.path ?? t.workspace.allSources
  // Another scope, or a library that changed, starts these views afresh.
  const researchKey = `${scope?.id ?? 'all'}:${library.resetCount}`
  return <>
    <Pane shown={view === 'chat'}><Chat key={researchKey} documentCount={searchable.length} documentsReady={ready} onAdd={() => onAdd(scope?.canWrite ? scope.id : null)} folderId={scope?.id} libraryRevision={library.revision} scopeLabel={scopeLabel} /></Pane>
    {opened.explore && ready && <Pane shown={view === 'explore'}><Explore key={researchKey} documents={searchable} folderId={scope?.id} scopeLabel={scopeLabel} /></Pane>}
    {opened.wiki && ready && <Pane shown={view === 'wiki'}>{scope ? <WikiHome key={scope.id} folder={scope} documents={documents} onOpenDocument={onOpenDocument} /> : <ChooseWikiFolder />}</Pane>}
  </>
}

function documentsIn(library: LibraryState, folder: Folder): Doc[] {
  const inside = subtreeIds(library.folders, folder.id)
  return library.documents.filter(d => d.folderId != null && inside.has(d.folderId))
}

function ChooseWikiFolder() {
  const { t } = useI18n()
  return <div className="flex flex-1 flex-col items-center justify-center gap-5 p-5 text-center sm:px-10"><Mascot scene="read" className="w-36 sm:w-44" /><p role="status" className="max-w-sm text-sm leading-6 text-muted">{t.workspace.chooseFolderForWiki}</p></div>
}
