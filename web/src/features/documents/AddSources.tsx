import { useState } from 'react'
import { ArrowLeftIcon, GitBranchIcon } from '@phosphor-icons/react'
import { Button } from '../../components/ui'
import type { Doc } from '../../api'
import { useI18n } from '../../i18n'
import { FileDrop } from './sources/FileDrop'
import { PasteText } from './sources/PasteText'
import { documentOf, fileSource, textSource } from './sources/sourceList'
import { SourceOptions } from './sources/SourceOptions'
import { SourceRow } from './sources/SourceRow'
import { useSourceQueue } from './sources/useSourceQueue'
import type { LibraryState } from './useLibrary'

/**
 * The page where sources are added: several files at once, pasted text, or a code repository. Files are sent one after
 * the other; each upload ends as soon as the server has saved the passages, and the embedding goes on in the background,
 * so the row then follows the document's indexing through the library.
 */
export function AddSources({ library, folderId, onFolderChange, onBack, onConnect, onOpen }: {
  library: LibraryState; folderId: number | null; onFolderChange: (id: number | null) => void
  onBack: () => void; onConnect: (parentId: number | null) => void; onOpen: (document: Doc) => void
}) {
  const { t } = useI18n()
  const queue = useSourceQueue(library)
  const { sources, sending } = queue
  const [options, setOptions] = useState({ index: true, ocr: true })
  const readsImages = library.ocr === true
  const writable = library.folders.filter(folder => folder.canWrite)
  const destinationUnavailable = folderId !== null && !writable.some(folder => folder.id === folderId)
  const queued = sources.filter(source => source.state === 'queued')
  const send = () => { if (!destinationUnavailable) void queue.send(folderId, { ...options, ocr: readsImages && options.ocr }) }

  return <div className="min-h-0 flex-1 overflow-y-auto">
    <div className="mx-auto w-full max-w-3xl space-y-8 px-5 py-6 sm:px-10 sm:py-8">
      <div className="space-y-2">
        <Button variant="ghost" className="-ml-3 px-3" onClick={onBack}><ArrowLeftIcon size={18} aria-hidden />{t.sources.back}</Button>
        <h1 className="font-display text-3xl">{t.sources.title}</h1>
        <p className="text-sm leading-6 text-muted">{t.sources.description}</p>
      </div>

      <SourceOptions folders={writable} folderId={folderId} destinationUnavailable={destinationUnavailable} readsImages={readsImages} options={options} disabled={sending}
        onFolderChange={onFolderChange} onOptionsChange={setOptions} />
      <FileDrop readsImages={readsImages} onFiles={files => queue.add(files.map(file => fileSource(file, readsImages)))} />

      <section aria-labelledby="sources-list" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="sources-list" className="text-sm font-semibold">{t.sources.listTitle} <span className="ml-1 text-xs font-normal text-muted">{sources.length}</span></h2>
          {sources.some(source => source.state === 'added') && <Button variant="ghost" className="px-3 text-xs" disabled={sending} onClick={queue.clearAdded}>{t.sources.clearAdded}</Button>}
        </div>
        {sources.length ? <ul className="space-y-2" aria-label={t.sources.listTitle} aria-live="polite">{sources.map(source => <SourceRow key={source.key} source={source} document={documentOf(source, library)} queue={queue} onOpen={onOpen} />)}</ul> : <p className="text-sm text-muted">{t.sources.empty}</p>}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs leading-5 text-muted">{t.sources.background}</p>
          <Button className="shrink-0" busy={sending} disabled={!queued.length || destinationUnavailable || queued.some(source => !source.title.trim())} onClick={send}>{t.sources.addAll(queued.length)}</Button>
        </div>
      </section>

      <PasteText onAdd={(title, text) => queue.add([textSource(title, text)])} />

      <section aria-labelledby="sources-repository" className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-5 sm:flex-row sm:items-center">
        <GitBranchIcon size={26} className="shrink-0 text-accent" aria-hidden />
        <div className="min-w-0 flex-1"><h2 id="sources-repository" className="text-sm font-semibold">{t.sources.repositoryTitle}</h2><p className="mt-1 text-xs leading-5 text-muted">{t.sources.repositoryText}</p></div>
        <Button variant="secondary" onClick={() => onConnect(folderId)}>{t.sources.connect}</Button>
      </section>
    </div>
  </div>
}
