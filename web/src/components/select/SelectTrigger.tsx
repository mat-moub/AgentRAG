import type { KeyboardEvent, Ref } from 'react'
import { CaretDownIcon } from '@phosphor-icons/react'
import type { SelectOption } from './options'

/** The button that shows the chosen option and opens the list. `activeId` is the option the keyboard is on, when the button holds the focus. */
export function SelectTrigger({ ref, id, label, listId, activeId, describedBy, expanded, selected, placeholder, compact, disabled, autoFocus, onKeyDown, onClick }: {
  ref: Ref<HTMLButtonElement>; id: string; label: string; listId: string; activeId?: string; describedBy?: string; expanded: boolean
  selected?: SelectOption; placeholder: string; compact: boolean; disabled: boolean; autoFocus?: boolean
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void; onClick: () => void
}) {
  const text = selected?.selectedLabel ?? selected?.label
  return <button ref={ref} id={id} type="button" role="combobox" aria-label={label} aria-haspopup="listbox"
    aria-expanded={expanded} aria-controls={expanded ? listId : undefined} aria-activedescendant={expanded ? activeId : undefined}
    aria-describedby={describedBy} disabled={disabled} autoFocus={autoFocus} onKeyDown={onKeyDown}
    onClick={onClick}
    className={compact
      ? `flex min-h-9 w-full items-center gap-1 rounded-control px-2 text-left text-sm font-medium tracking-wide text-muted transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60 ${expanded ? 'bg-subtle text-ink' : ''}`
      : `flex min-h-12 w-full items-center gap-2.5 rounded-control border bg-surface px-3.5 py-3 text-left text-sm text-ink transition-colors hover:border-muted/60 focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60 ${expanded ? 'border-accent ring-1 ring-accent' : 'border-line'}`}>
    {!compact && selected?.icon && <span className={`shrink-0 ${selected.accent ? 'text-accent' : 'text-muted'}`} aria-hidden>{selected.icon}</span>}
    <span className={`min-w-0 ${compact ? '' : 'flex-1'} truncate ${selected ? '' : 'text-muted'}`} title={text}>{(compact ? selected?.short : undefined) ?? text ?? placeholder}</span>
    <CaretDownIcon size={16} aria-hidden className={`shrink-0 text-muted transition-transform ${expanded ? 'rotate-180' : ''}`} />
  </button>
}
