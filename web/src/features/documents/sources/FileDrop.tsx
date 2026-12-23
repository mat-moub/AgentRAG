import { useRef, useState } from 'react'
import type { DragEvent } from 'react'
import { UploadSimpleIcon } from '@phosphor-icons/react'
import { Button } from '../../../components/ui'
import { useI18n } from '../../../i18n'

/** Chooses files with a button or by dropping them. `readsImages`: scanned pages and pictures are accepted. */
export function FileDrop({ readsImages, onFiles }: { readsImages: boolean; onFiles: (files: File[]) => void }) {
  const { t } = useI18n()
  const [dragging, setDragging] = useState(false)
  // Entering a child of the area also leaves the area itself: only the outermost leave ends the drag.
  const dragDepth = useRef(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const add = (files: FileList | null) => { if (files?.length) onFiles(Array.from(files)) }
  function dragProps() {
    const files = (event: DragEvent) => event.dataTransfer.types.includes('Files')
    return {
      onDragEnter: (event: DragEvent) => { if (!files(event)) return; event.preventDefault(); dragDepth.current += 1; setDragging(true) },
      onDragOver: (event: DragEvent) => { if (!files(event)) return; event.preventDefault(); event.dataTransfer.dropEffect = 'copy' },
      onDragLeave: (event: DragEvent) => { event.preventDefault(); dragDepth.current = Math.max(0, dragDepth.current - 1); if (dragDepth.current === 0) setDragging(false) },
      onDrop: (event: DragEvent) => { if (!files(event)) return; event.preventDefault(); dragDepth.current = 0; setDragging(false); add(event.dataTransfer.files) },
    }
  }

  return <section aria-labelledby="sources-files" className="space-y-3">
    <h2 id="sources-files" className="sr-only">{t.sources.files}</h2>
    <input ref={fileInput} type="file" multiple hidden aria-label={t.sources.files} accept={readsImages ? '.pdf,.txt,.md,.csv,.jpg,.jpeg,.png' : '.pdf,.txt,.md,.csv'} onChange={event => { add(event.target.files); event.target.value = '' }} />
    {/* oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- dropping files is a shortcut; the choose button stays keyboard accessible */}
    <div {...dragProps()} className={`flex flex-col gap-4 rounded-panel border border-dashed p-5 transition-colors sm:flex-row sm:items-center ${dragging ? 'border-accent bg-accent/10 ring-2 ring-accent/20' : 'border-line bg-surface'}`}>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <UploadSimpleIcon size={26} className="shrink-0 text-accent" aria-hidden />
        <div className="min-w-0"><p className="text-sm font-medium" role="status">{dragging ? t.sources.dropActive : readsImages ? t.sources.dropHereOrImages : t.sources.dropHere}</p><p className="mt-1 text-xs leading-5 text-muted">{t.sources.orChoose} · {readsImages ? t.sources.fileHelpOcr : t.sources.fileHelp}</p></div>
      </div>
      <Button variant="secondary" onClick={() => fileInput.current?.click()}>{t.sources.choose}</Button>
    </div>
  </section>
}
