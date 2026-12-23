import { ArrowClockwiseIcon } from '@phosphor-icons/react'
import { Button } from '../../../components/ui'
import * as api from '../../../api'
import { useI18n } from '../../../i18n'
import { ScanNotes } from '../ScanNotes'
import { useRoleLabel } from './useRoleLabel'

/** What a folder or document holds and its state, above its actions. */
export function ItemDetails({ folder, document, repository, busy, onRetry }: {
  folder?: api.Folder; document?: api.Doc; repository?: api.Repository; busy: boolean; onRetry: (documentId: number) => void
}) {
  return <div className="mb-3 space-y-2 text-[13px] leading-5 break-words text-muted">
    {folder && <FolderSummary folder={folder} />}
    {document && <>
      <DocumentSummary document={document} />
      {document.indexingStatus !== undefined && document.indexingStatus !== 'ready' && <IndexingState document={document} busy={busy} onRetry={() => onRetry(document.id)} />}
      <ScanNotes document={document} className="" />
    </>}
    {repository && <RepositorySummary repository={repository} />}
  </div>
}

function FolderSummary({ folder }: { folder: api.Folder }) {
  const { t } = useI18n()
  const roleLabel = useRoleLabel()
  const inherited = folder.shareRootId !== null && folder.shareRootId !== folder.id
  return <p>{t.library.folderSummary(roleLabel(folder.role), folder.documentCount, folder.folderCount)}{inherited && <><br />{t.library.inheritedAll(folder.shareRootName ?? '')}</>}</p>
}

function DocumentSummary({ document }: { document: api.Doc }) {
  const { t } = useI18n()
  return <p>{`${document.indexed === false ? t.library.notIndexedReading : t.common.passages(document.chunks)}${document.addedBy ? t.library.addedBy(document.addedBy) : ''}`}</p>
}

function IndexingState({ document, busy, onRetry }: { document: api.Doc; busy: boolean; onRetry: () => void }) {
  const { t } = useI18n()
  const failed = document.indexingStatus === 'failed'
  return <>
    <p className={failed ? 'text-danger' : ''}>{api.indexingLabel(document)}{document.chunks > 0 && ` · ${t.sources.indexingProgress(document.indexedChunks ?? 0, document.chunks)}`}{document.indexingError && <><br />{document.indexingError}</>}</p>
    {failed && document.canWrite !== false && <Button variant="secondary" busy={busy} onClick={onRetry}><ArrowClockwiseIcon size={18} aria-hidden />{api.failedReading(document) ? t.sources.retryReading : t.sources.retryIndexing}</Button>}
  </>
}

function RepositorySummary({ repository }: { repository: api.Repository }) {
  const { t } = useI18n()
  return <p>{api.repositoryHostName(repository.provider)} · {repository.repository} · {t.library.branch(repository.branch)}<br />{api.repositoryStatus(repository)}{repository.lastError && <><br />{t.library.lastAttempt(repository.lastError)}</>}</p>
}
