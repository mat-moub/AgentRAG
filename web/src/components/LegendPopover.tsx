import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import { InfoIcon } from '@phosphor-icons/react'

/**
 * A legend kept out of the way of a chart or graph: a small button in a corner of it, whose panel shows while the
 * button or the panel is hovered or focused, and stays open once the button is clicked, until a second click or Escape.
 * The panel may hold controls, such as filters: it stays open while the pointer or the focus is inside it. Place it in
 * a positioned frame with `className` (e.g. "top-2 right-2"); `up` opens the panel above the button.
 */
export function LegendPopover({ label, title, children, className = '', panelClassName = 'w-80 max-h-80', up = false, marked = false }: {
  label: ReactNode; title: string; children: ReactNode; className?: string; panelClassName?: string; up?: boolean
  /** Shows a dot on the button, e.g. while some filters hide part of the graph. */
  marked?: boolean
}) {
  const [pinned, setPinned] = useState(false)
  const id = useId()
  return <div className={`group/legend absolute z-30 ${className}`}>
    <button type="button" aria-expanded={pinned} aria-controls={id} onClick={() => setPinned(value => !value)}
      onKeyDown={e => { if (e.key === 'Escape') setPinned(false) }}
      className={`relative flex min-h-8 items-center gap-1.5 rounded-control border px-2.5 text-xs font-medium shadow-sm transition-colors after:absolute after:-inset-1.5 ${pinned
        ? 'border-ink bg-ink text-surface' : 'border-line bg-surface/90 text-muted hover:text-ink'}`}>
      <InfoIcon size={14} aria-hidden />{label}
      {marked && <span aria-hidden className="size-1.5 rounded-full bg-accent" />}
    </button>
    {/* Padding rather than a margin between the button and the panel, so the pointer keeps the hover on its way. */}
    <div id={id} role="region" aria-label={title}
      className={`absolute right-0 max-w-[calc(100vw-3rem)] ${up ? 'bottom-full pb-2' : 'top-full pt-2'} ${pinned ? 'block' : 'hidden group-focus-within/legend:block group-hover/legend:block'}`}>
      <div className={`thin-scroll overflow-y-auto rounded-control border border-line bg-surface/90 p-4 text-left shadow-lg backdrop-blur-sm ${panelClassName}`}>{children}</div>
    </div>
  </div>
}
