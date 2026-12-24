import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { Button, Dialog } from './ui'

export interface ItemAction {
  key: string
  icon: ReactNode
  label: string
  onClick: () => void
  busy?: boolean
  disabled?: boolean
  /** Offered as a large tile at the top of the sheet. */
  featured?: boolean
  danger?: boolean
}

interface ActionsPanelProps {
  title: string
  description?: string
  /** What the item is and its state, above the actions. */
  details?: ReactNode
  /** Related actions, separated by a line in the menu. */
  groups: ItemAction[][]
  /** Result of an action that leaves the panel open. */
  status?: ReactNode
  /** The button that opened the panel. */
  anchor?: HTMLElement
  /** Where the menu stands: beside the button, as in the library, or under it, their right edges aligned. */
  placement?: 'beside' | 'below'
  onClose: () => void
}

/** The menu is for large screens only; on narrower ones the library itself is in a dialog, and a sheet is easier to touch. */
const menuFits = (anchor?: HTMLElement): anchor is HTMLElement =>
  !!anchor?.isConnected && !anchor.closest('dialog') && window.matchMedia('(min-width: 1024px)').matches

/** The actions of an item, such as a folder or a graph: a menu at its button on large screens, a sheet or window elsewhere. */
export function ActionsPanel({ anchor, ...props }: ActionsPanelProps) {
  const [menuAnchor] = useState(() => menuFits(anchor) ? anchor : null)
  return menuAnchor ? <ActionsMenu {...props} anchor={menuAnchor} /> : <ActionsSheet {...props} />
}

function ActionRow({ action }: { action: ItemAction }) {
  return <Button variant={action.danger ? 'dangerGhost' : 'ghost'} busy={action.busy} disabled={action.disabled} onClick={action.onClick}
    className={`w-full justify-start gap-3 px-3 text-left ${action.danger ? '' : 'text-ink [&_svg]:text-muted'}`}>{!action.busy && action.icon}<span className="min-w-0 break-words">{action.label}</span></Button>
}

function ActionsSheet({ title, description, details, groups, status, onClose }: Omit<ActionsPanelProps, 'anchor'>) {
  const actions = groups.flat()
  const featured = actions.filter(action => action.featured)
  // A single tile would look like a banner: it stays a row.
  const tiles = featured.length > 1 ? featured : []
  const rows = actions.filter(action => !tiles.includes(action) && !action.danger)
  const danger = actions.filter(action => action.danger)
  return <Dialog title={title} description={description} onClose={onClose}>
    {details}
    {tiles.length > 0 && <div className={`mb-3 grid gap-2 ${tiles.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
      {tiles.map(action => <button key={action.key} type="button" onClick={action.onClick} className="flex min-h-21 min-w-0 flex-col items-center justify-center gap-2 rounded-lg bg-subtle px-2 py-3 text-[13px] leading-4 font-medium transition-colors hover:bg-line [&_svg]:text-accent">{action.icon}<span className="max-w-full break-words">{action.label}</span></button>)}
    </div>}
    {status}
    <div className="-mx-3 flex flex-col">
      {rows.map(action => <ActionRow key={action.key} action={action} />)}
      {danger.length > 0 && <div className={rows.length ? 'mt-2 border-t border-line pt-2' : ''}>{danger.map(action => <ActionRow key={action.key} action={action} />)}</div>}
    </div>
  </Dialog>
}

function ActionsMenu({ title, description, details, groups, status, anchor, placement = 'beside', onClose }: Omit<ActionsPanelProps, 'anchor'> & { anchor: HTMLElement }) {
  const panel = useRef<HTMLDivElement>(null)
  const nativePopover = typeof HTMLElement.prototype.showPopover === 'function'
  const dismiss = useEffectEvent(onClose)

  useLayoutEffect(() => {
    const element = panel.current!
    element.showPopover?.()
    function position() {
      // A refreshed library may have removed the row: the menu then stays where it is.
      if (!anchor.isConnected) return
      const row = anchor.getBoundingClientRect()
      const margin = 12
      const [left, top] = placement === 'below' ? [row.right - element.offsetWidth, row.bottom + 4] : [row.right + 4, row.top]
      element.style.left = `${Math.max(margin, Math.min(left, window.innerWidth - element.offsetWidth - margin))}px`
      element.style.top = `${Math.max(margin, Math.min(top, window.innerHeight - element.offsetHeight - margin))}px`
    }
    position()
    element.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
    // The wiki entry arrives after the menu opens and changes its height.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(position)
    observer?.observe(element)
    window.addEventListener('scroll', position, true)
    return () => { observer?.disconnect(); window.removeEventListener('scroll', position, true) }
  }, [anchor, placement])

  useEffect(() => {
    // The opening button toggles the menu itself.
    const outside = (event: PointerEvent) => { if (event.target instanceof Node && !panel.current?.contains(event.target) && !anchor.contains(event.target)) dismiss() }
    const escape = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); dismiss() } }
    const resize = () => dismiss()
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', escape)
    window.addEventListener('resize', resize)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', escape)
      window.removeEventListener('resize', resize)
    }
  }, [anchor])

  function move(event: KeyboardEvent<HTMLDivElement>) {
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const next = event.key === 'ArrowDown' ? (current + 1) % buttons.length
      : event.key === 'ArrowUp' ? (current <= 0 ? buttons.length : current) - 1
        : event.key === 'Home' ? 0
          : event.key === 'End' ? buttons.length - 1 : null
    if (next === null) return
    event.preventDefault()
    buttons[next]?.focus()
  }

  // Not an ARIA menu: it also holds text about the item, which a menu may not contain.
  // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- arrow keys move between the buttons inside
  return <div ref={panel} role="dialog" aria-label={title} popover={nativePopover ? 'manual' : undefined} onKeyDown={move}
    onBlur={event => { if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget) && !anchor.contains(event.relatedTarget)) onClose() }}
    className="fixed inset-auto z-40 m-0 max-h-[calc(100dvh-1.5rem)] w-72 animate-enter overflow-y-auto rounded-panel border border-line bg-surface p-1.5 text-ink shadow-[0_8px_28px_rgb(37_39_36/12%)]">
    {(description || details) && <div className="px-3 pt-2 pb-1">{description && <p className="mb-2 text-xs leading-5 break-words text-muted">{description}</p>}{details}</div>}
    {status && <div className="px-3">{status}</div>}
    {groups.filter(group => group.length > 0).map(group => <div key={group[0].key} className="border-t border-line py-1.5 first:border-t-0 first:pt-0 last:pb-0">{group.map(action => <ActionRow key={action.key} action={action} />)}</div>)}
  </div>
}
