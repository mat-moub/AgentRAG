import { useId, useState } from 'react'
import { BooksIcon, FolderIcon, UsersIcon } from '@phosphor-icons/react'
import type { Folder } from '../../api'
import { useI18n } from '../../i18n'

/** From this many folders, a search field filters the list. */
const SEARCH_FROM = 8

/**
 * Chooses the destination of a move in a visible list. `value` is a folder ID, `null` for the library root; the current
 * location is shown but cannot be chosen. Supply only the folders allowed for the operation.
 */
export function FolderPicker({ label, folders, value, current, includeRoot, rootLabel, disabled, onValueChange }: {
  label: string; folders: Folder[]; value: number | null; current: number | null; includeRoot: boolean; rootLabel: string
  disabled?: boolean; onValueChange: (value: number | null) => void
}) {
  const { t } = useI18n()
  const name = useId()
  const [query, setQuery] = useState('')
  const sorted = folders.toSorted((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }))
  const search = query.trim().toLocaleLowerCase()
  const shown = sorted.filter(folder => folder.path.toLocaleLowerCase().includes(search))
  const options = [
    ...(includeRoot && !search ? [{ id: null, label: rootLabel, parents: '', shared: false }] : []),
    ...shown.map(folder => ({ id: folder.id, label: folder.name, parents: folder.path.split(' / ').slice(0, -1).join(' / '), shared: folder.shareRootId !== null })),
  ]
  const first = options.find(option => option.id !== current)
  return <fieldset disabled={disabled} className="min-w-0">
    <legend className="sr-only">{label}</legend>
    {folders.length >= SEARCH_FROM && <input type="search" className="field mb-2" aria-label={t.folderSelect.searchPlaceholder} placeholder={t.folderSelect.searchPlaceholder} value={query} onChange={event => setQuery(event.target.value)} />}
    <div className="thin-scroll -mx-3 max-h-[min(20rem,45dvh)] overflow-y-auto">
      {options.map(option => {
        const here = option.id === current
        const checked = !here && option.id === value
        const Icon = option.id === null ? BooksIcon : option.shared ? UsersIcon : FolderIcon
        return <label key={option.id ?? 'root'} className={`flex min-h-12 items-center gap-3 rounded-control px-3 py-2 text-[15px] ${here ? 'text-muted' : checked ? 'bg-primary/10 font-semibold' : 'cursor-pointer font-medium hover:bg-subtle'} has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-accent`}>
          <Icon size={20} aria-hidden className={`shrink-0 ${checked ? 'text-accent' : 'text-muted'}`} />
          <span className="min-w-0 flex-1 break-words">{option.label}{option.parents && <span className="block text-xs font-normal text-muted">{option.parents}</span>}</span>
          {here ? <span className="shrink-0 text-xs">{t.library.currentLocation}</span>
            : <input type="radio" name={name} checked={checked} data-autofocus={option === first || undefined} onChange={() => onValueChange(option.id)} className="size-5 shrink-0 accent-accent focus-visible:outline-none" />}
        </label>
      })}
      {options.length === 0 && <p role="status" className="px-3 py-4 text-sm text-muted">{t.folderSelect.empty}</p>}
    </div>
  </fieldset>
}
