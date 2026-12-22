import { useEffect, useId, useRef } from 'react'
import type { ButtonHTMLAttributes, InputHTMLAttributes, PointerEvent, ReactNode } from 'react'
import { CircleNotchIcon, WarningCircleIcon, XIcon } from '@phosphor-icons/react'
import { twMerge } from 'tailwind-merge'
import { useI18n } from '../i18n'

export { Select } from './Select'
export type { SelectOption, SelectProps } from './Select'

const variants = {
  primary: 'border-transparent bg-primary text-surface hover:bg-primary/90',
  secondary: 'border-line bg-transparent text-ink hover:bg-subtle',
  ghost: 'border-transparent bg-transparent text-muted hover:bg-subtle hover:text-ink',
  danger: 'border-transparent bg-danger text-white hover:bg-danger/90',
  dangerGhost: 'border-transparent bg-transparent text-danger hover:bg-danger-surface',
}

export function Button({ variant = 'primary', busy = false, className = '', children, disabled, type = 'button', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof variants; busy?: boolean }) {
  return <button type={type} disabled={disabled || busy} aria-busy={busy || undefined} className={twMerge('inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-control border px-4 py-2.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:shrink-0', variants[variant], className)} {...props}>
    {busy && <CircleNotchIcon aria-hidden size={18} className="motion-safe:animate-spin" />}{children}
  </button>
}

export function IconButton({ label, children, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <Button variant="ghost" aria-label={label} title={label} className={`size-11 p-0 ${className}`} {...props}>{children}</Button>
}

export function Field({ label, hint, id, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const generatedId = useId()
  const fieldId = id ?? generatedId
  return <div className="space-y-2">
    <label htmlFor={fieldId} className="block text-sm font-medium">{label}</label>
    <input id={fieldId} className="field" aria-describedby={hint ? `${fieldId}-hint` : undefined} {...props} />
    {hint && <p id={`${fieldId}-hint`} className="text-xs leading-5 text-muted">{hint}</p>}
  </div>
}

export function Notice({ children }: { children: ReactNode }) {
  return <div role="alert" className="flex items-start gap-2.5 rounded-control bg-danger-surface p-3 text-sm leading-6 text-danger">
    <WarningCircleIcon size={20} className="mt-0.5 shrink-0" aria-hidden /><div className="min-w-0 break-words">{children}</div>
  </div>
}

/**
 * The action row of a `Dialog`. It stays in view while the content scrolls; on phones the buttons stack at full width,
 * the last one (the main action) on top.
 */
export function DialogFooter({ children, className }: { children: ReactNode; className?: string }) {
  return <div data-dialog-footer className={twMerge('sticky bottom-0 z-10 -mx-5 mt-5 flex flex-col-reverse gap-2 border-t border-line bg-canvas px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:-mx-6 sm:flex-row sm:justify-end sm:px-6 sm:py-4', className)}>{children}</div>
}

/** Distance a sheet must be pulled down before it closes. */
const DISMISS_DISTANCE = 90

/**
 * Native modal supplies focus trapping, Escape handling and focus restoration. A bottom sheet on phones, a centred
 * window from `sm`.
 */
export function Dialog({ title, onClose, children, description, dismissible = true, wide = false }: { title: string; description?: string; onClose: () => void; children: ReactNode; dismissible?: boolean; wide?: boolean }) {
  const { t } = useI18n()
  const ref = useRef<HTMLDialogElement>(null)
  const dragStart = useRef<number | null>(null)
  const titleId = useId()
  const descriptionId = useId()
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    const target = dialog.querySelector<HTMLElement>('[data-autofocus]:not(:disabled)')
      ?? dialog.querySelector<HTMLElement>('input:not([type="hidden"]):not(:disabled), textarea:not(:disabled), select:not(:disabled), [role="combobox"]:not(:disabled)')
    target?.focus()
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    // Phones that lay the keyboard over the page (iOS) would hide the bottom of the sheet: lift it by the covered height.
    const viewport = window.visualViewport
    const lift = () => {
      if (!viewport) return
      const covered = viewport.scale > 1.01 ? 0 : Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
      dialog.style.setProperty('--keyboard-inset', `${Math.round(covered)}px`)
    }
    viewport?.addEventListener('resize', lift)
    viewport?.addEventListener('scroll', lift)
    return () => {
      viewport?.removeEventListener('resize', lift)
      viewport?.removeEventListener('scroll', lift)
      dialog.close(); document.body.style.overflow = previousOverflow
    }
  }, [])
  function drag(event: PointerEvent<HTMLDivElement>) {
    if (dragStart.current === null) return
    ref.current!.style.translate = `0 ${Math.max(0, event.clientY - dragStart.current)}px`
  }
  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (dragStart.current === null) return
    const pulled = event.clientY - dragStart.current
    dragStart.current = null
    if (event.type === 'pointerup' && pulled > DISMISS_DISTANCE) onClose()
    else ref.current!.style.translate = ''
  }
  // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- backdrop click; Escape closes through onCancel
  return <dialog ref={ref} aria-labelledby={titleId} aria-describedby={description ? descriptionId : undefined} onCancel={e => { e.preventDefault(); if (dismissible) onClose() }} onClick={e => { if (e.target === e.currentTarget && dismissible) onClose() }} className={`dialog-sheet overflow-x-hidden overflow-y-auto border-line sm:border bg-canvas p-0 text-ink ${wide ? 'sm:max-w-4xl' : 'sm:max-w-lg'}`}>
    <header className="sticky top-0 z-10 bg-canvas px-5 pb-2 sm:px-6 sm:pt-5">
      {/* The grabber is a touch shortcut; the close button does the same for the keyboard and assistive technology. */}
      <div aria-hidden className="-mx-5 flex h-6 touch-none items-center justify-center sm:hidden"
        onPointerDown={event => { if (!dismissible) return; dragStart.current = event.clientY; event.currentTarget.setPointerCapture?.(event.pointerId) }}
        onPointerMove={drag} onPointerUp={endDrag} onPointerCancel={endDrag}><span className="h-1 w-9 rounded-full bg-muted/40" /></div>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 pt-1.5"><h2 id={titleId} className="text-xl leading-snug font-semibold tracking-tight break-words">{title}</h2></div>
        <IconButton label={t.common.closeDialog} disabled={!dismissible} onClick={onClose} className="-mr-3"><XIcon size={20} /></IconButton>
      </div>
    </header>
    <div className="px-5 pb-6 has-[[data-dialog-footer]]:pb-0 sm:px-6">{description && <p id={descriptionId} className="mb-4 text-sm leading-6 break-words text-muted">{description}</p>}{children}</div>
  </dialog>
}
