import { CheckIcon } from '@phosphor-icons/react'
import type { SelectOption } from './options'

/** `active` is the option the keyboard is on. */
export function OptionRow({ id, option, selected, active, onActivate, onChoose }: {
  id: string; option: SelectOption; selected: boolean; active: boolean; onActivate: () => void; onChoose: () => void
}) {
  const descriptionId = `${id}-description`
  // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus -- focus stays on the combobox (aria-activedescendant), which handles the keyboard
  return <div id={id} role="option" aria-label={option.selectedLabel ?? option.label}
    aria-describedby={option.description ? descriptionId : undefined}
    aria-selected={selected} aria-disabled={option.disabled || undefined} onPointerMove={() => { if (!option.disabled) onActivate() }} onPointerDown={event => event.preventDefault()} onClick={onChoose}
    className={`flex min-h-11 items-center gap-2.5 rounded-control py-2.5 pr-3 text-sm ${option.disabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'} ${selected ? 'bg-primary/8 text-ink' : active ? 'bg-subtle' : ''}`}
    style={{ paddingLeft: `${12 + Math.min(option.depth ?? 0, 3) * 12}px` }}>
    {option.icon && <span aria-hidden className={`shrink-0 ${selected ? 'text-accent' : 'text-muted'}`}>{option.icon}</span>}
    <span className="min-w-0 flex-1"><span className="block break-words font-medium">{option.label}</span>{option.description && <span id={descriptionId} className="mt-0.5 block break-words text-xs leading-5 text-muted">{option.description}</span>}</span>
    {option.meta && <span className="shrink-0 text-[11px] text-muted">{option.meta}</span>}
    <span className="flex size-4 shrink-0 items-center justify-center">{selected && <CheckIcon size={16} weight="bold" aria-hidden className="text-accent" />}</span>
  </div>
}
