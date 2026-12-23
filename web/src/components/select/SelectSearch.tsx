import type { Ref } from 'react'
import { MagnifyingGlassIcon } from '@phosphor-icons/react'

/** The field that filters the options; it holds the focus while the list is open. */
export function SelectSearch({ ref, label, listId, activeId, query, onQueryChange }: {
  ref: Ref<HTMLInputElement>; label: string; listId: string; activeId?: string; query: string; onQueryChange: (query: string) => void
}) {
  return <div className="relative shrink-0 border-b border-line p-2">
    <MagnifyingGlassIcon size={18} aria-hidden className="pointer-events-none absolute top-1/2 left-5 -translate-y-1/2 text-muted" />
    <input ref={ref} type="text" role="searchbox" aria-label={label} aria-controls={listId} aria-activedescendant={activeId} autoComplete="off" spellCheck={false} value={query} onChange={event => onQueryChange(event.target.value)} placeholder={label} className="min-h-11 w-full rounded-control border-0 bg-transparent py-2 pr-3 pl-9 text-sm placeholder:text-muted focus:outline-none" />
  </div>
}
