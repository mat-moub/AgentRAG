import { FolderSelect } from '../../../components/FolderSelect'
import type { AddOptions, Folder } from '../../../api'
import { useI18n } from '../../../i18n'

/** Where the sources go and how they are read. `folders` are those the user may write in. */
export function SourceOptions({ folders, folderId, destinationUnavailable, readsImages, options, disabled, onFolderChange, onOptionsChange }: {
  folders: Folder[]; folderId: number | null; destinationUnavailable: boolean; readsImages: boolean; options: Required<AddOptions>; disabled: boolean
  onFolderChange: (id: number | null) => void; onOptionsChange: (options: Required<AddOptions>) => void
}) {
  const { t } = useI18n()
  const shared = !!folders.find(folder => folder.id === folderId)?.shareRootId
  return <div className="grid gap-5 sm:grid-cols-2">
    <div className="space-y-2">
      <label htmlFor="sources-destination" className="block text-sm font-medium">{t.documents.destination}</label>
      <FolderSelect id="sources-destination" label={t.documents.destination} folders={folders} value={folderId} onValueChange={onFolderChange} disabled={disabled} unavailableLabel={t.documents.destinationUnwritable} aria-describedby="sources-destination-help" />
      <p id="sources-destination-help" className="text-xs leading-5 text-muted">{destinationUnavailable ? t.documents.accessChanged : shared ? t.documents.everyoneCanConsult : t.documents.onlyYou}</p>
    </div>
    <div className="space-y-4 sm:pt-8">
      <Option id="sources-index" label={t.documents.index} help={options.index ? t.documents.indexHelp : t.documents.noIndexHelp} checked={options.index} disabled={disabled} onChange={index => onOptionsChange({ ...options, index })} />
      {readsImages && <Option id="sources-ocr" label={t.documents.ocr} help={t.documents.ocrHelp} checked={options.ocr} disabled={disabled} onChange={ocr => onOptionsChange({ ...options, ocr })} />}
    </div>
  </div>
}

function Option({ id, label, help, checked, disabled, onChange }: { id: string; label: string; help: string; checked: boolean; disabled: boolean; onChange: (checked: boolean) => void }) {
  return <div className="flex items-start gap-3">
    <input id={id} type="checkbox" className="mt-1 size-4 shrink-0 accent-primary" checked={checked} onChange={event => onChange(event.target.checked)} disabled={disabled} aria-describedby={`${id}-help`} />
    <div><label htmlFor={id} className="text-sm font-medium">{label}</label><p id={`${id}-help`} className="text-xs leading-5 text-muted">{help}</p></div>
  </div>
}
