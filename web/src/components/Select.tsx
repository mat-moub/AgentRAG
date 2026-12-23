import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { CaretDownIcon, MagnifyingGlassIcon } from '@phosphor-icons/react'
import { twMerge } from 'tailwind-merge'
import { useI18n } from '../i18n'
import { OptionRow } from './select/OptionRow'
import { filterOptions, matchTyped } from './select/options'
import type { SelectOption } from './select/options'
import { usePopoverPanel } from './select/usePopoverPanel'

export type { SelectOption } from './select/options'

export interface SelectProps {
  id?: string
  name?: string
  label: string
  value: string
  options: SelectOption[]
  onValueChange: (value: string) => void
  disabled?: boolean
  searchable?: boolean
  searchPlaceholder?: string
  emptyMessage?: string
  placeholder?: string
  className?: string
  autoFocus?: boolean
  /** A borderless, minimal trigger (the selected option's `short` text and a caret) instead of a field. */
  compact?: boolean
  'aria-describedby'?: string
}

/** Terrier Hub single select. The native popover top layer also works inside modal dialogs. */
export function Select({ id, name, label, value, options, onValueChange, disabled = false, searchable = false,
  searchPlaceholder: searchPlaceholderProp, emptyMessage: emptyMessageProp, placeholder: placeholderProp,
  className, autoFocus, compact = false, 'aria-describedby': describedBy }: SelectProps) {
  const { t } = useI18n()
  const searchPlaceholder = searchPlaceholderProp ?? t.select.searchPlaceholder
  const emptyMessage = emptyMessageProp ?? t.select.empty
  const placeholder = placeholderProp ?? t.select.placeholder
  const generatedId = useId()
  const triggerId = id ?? `${generatedId}-trigger`
  const listId = `${generatedId}-options`
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const popover = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const typeahead = useRef({ text: '', at: 0 })
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeValue, setActiveValue] = useState<string | null>(null)
  if (disabled && open) setOpen(false)
  const expanded = open && !disabled
  const nativePopover = typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function'
  const selected = options.find(option => option.value === value)
  const filtered = filterOptions(options, query)
  const enabled = filtered.filter(option => !option.disabled)
  const active = enabled.find(option => option.value === activeValue) ?? enabled[0]
  const optionId = (option: SelectOption) => `${listId}-${options.indexOf(option)}`
  const activeId = active && optionId(active)

  function show(direction: 'first' | 'last' = 'first') {
    if (disabled) return
    setQuery('')
    const available = options.filter(option => !option.disabled)
    setActiveValue(available.find(option => option.value === value)?.value ?? (direction === 'last' ? available.at(-1)?.value : available[0]?.value) ?? null)
    setOpen(true)
  }

  function close(restoreFocus = false) {
    setOpen(false)
    if (restoreFocus) trigger.current?.focus()
  }

  function choose(option: SelectOption) {
    if (option.disabled) return
    close(true)
    if (option.value !== value) onValueChange(option.value)
  }

  const collapse = useCallback(() => setOpen(false), [])
  usePopoverPanel({ root, trigger, popover, search }, expanded, searchable, collapse)

  useLayoutEffect(() => {
    if (!expanded || !activeId) return
    const option = document.getElementById(activeId)
    const container = list.current
    if (!option || !container) return
    if (option.offsetTop < container.scrollTop) container.scrollTop = option.offsetTop
    else if (option.offsetTop + option.offsetHeight > container.scrollTop + container.clientHeight)
      container.scrollTop = option.offsetTop + option.offsetHeight - container.clientHeight
  }, [expanded, activeId])

  function step(offset: 1 | -1) {
    const index = enabled.findIndex(option => option.value === active?.value)
    setActiveValue(enabled[(index + offset + enabled.length) % enabled.length]?.value ?? null)
  }

  /** A letter starts a search, or leads to the options that begin with it. */
  function type(event: KeyboardEvent<HTMLElement>) {
    if (searchable) {
      if (!expanded) show()
      setQuery(event.key)
      setActiveValue(null)
      search.current?.focus()
      return
    }
    const text = event.timeStamp - typeahead.current.at < 700 ? typeahead.current.text + event.key : event.key
    typeahead.current = { text, at: event.timeStamp }
    const match = matchTyped(options, text, expanded ? active?.value : value)
    if (match) { setActiveValue(match.value); setOpen(true) }
  }

  /** What a key does, or undefined when the browser keeps it. */
  function actionOf(event: KeyboardEvent<HTMLElement>): (() => void) | undefined {
    const { key } = event
    const typing = event.target === search.current
    if (key === 'ArrowDown') return () => expanded ? step(1) : show('first')
    if (key === 'ArrowUp') return () => expanded ? step(-1) : show('last')
    // In the search field these keys move the text cursor.
    if (key === 'Home' && expanded && (!typing || !query)) return () => setActiveValue(enabled[0]?.value ?? null)
    if (key === 'End' && expanded && (!typing || !query)) return () => setActiveValue(enabled.at(-1)?.value ?? null)
    if (key === 'Enter' || (key === ' ' && !typing)) return () => { if (!expanded) show(); else if (active) choose(active) }
    const letter = key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey
    return letter && !typing ? () => type(event) : undefined
  }

  function keyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Tab') { close(); return }
    if (event.key === 'Escape' && expanded) { event.preventDefault(); event.stopPropagation(); close(true); return }
    const action = actionOf(event)
    if (!action) return
    event.preventDefault()
    action()
  }

  return <div ref={root} className={twMerge('relative min-w-0 w-full', className)}>
    {name && <input type="hidden" name={name} value={value} disabled={disabled} />}
    <button ref={trigger} id={triggerId} type="button" role="combobox" aria-label={label} aria-haspopup="listbox"
      aria-expanded={expanded} aria-controls={expanded ? listId : undefined} aria-activedescendant={expanded && !searchable ? activeId : undefined}
      aria-describedby={describedBy} disabled={disabled} autoFocus={autoFocus} onKeyDown={keyDown}
      onClick={() => expanded ? close() : show()}
      className={compact
        ? `flex min-h-9 w-full items-center gap-1 rounded-control px-2 text-left text-sm font-medium tracking-wide text-muted transition-colors hover:bg-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60 ${expanded ? 'bg-subtle text-ink' : ''}`
        : `flex min-h-12 w-full items-center gap-2.5 rounded-control border bg-surface px-3.5 py-3 text-left text-sm text-ink transition-colors hover:border-muted/60 focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60 ${expanded ? 'border-accent ring-1 ring-accent' : 'border-line'}`}>
      {!compact && selected?.icon && <span className={`shrink-0 ${selected.accent ? 'text-accent' : 'text-muted'}`} aria-hidden>{selected.icon}</span>}
      <span className={`min-w-0 ${compact ? '' : 'flex-1'} truncate ${selected ? '' : 'text-muted'}`} title={selected?.selectedLabel ?? selected?.label}>{(compact ? selected?.short : undefined) ?? selected?.selectedLabel ?? selected?.label ?? placeholder}</span>
      <CaretDownIcon size={16} aria-hidden className={`shrink-0 text-muted transition-transform ${expanded ? 'rotate-180' : ''}`} />
    </button>
    {/* oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- handles keys bubbling from the search field and options */}
    <div ref={popover} popover={nativePopover ? 'auto' : undefined} hidden={!expanded} onToggle={event => { if (event.newState === 'closed') setOpen(false) }} onKeyDown={keyDown}
      className="select-popover fixed inset-auto m-0 flex flex-col overflow-hidden rounded-panel border border-line bg-surface p-0 text-ink shadow-[0_8px_28px_rgb(37_39_36/12%)]">
      {searchable && <div className="relative shrink-0 border-b border-line p-2"><MagnifyingGlassIcon size={18} aria-hidden className="pointer-events-none absolute top-1/2 left-5 -translate-y-1/2 text-muted" /><input ref={search} type="text" role="searchbox" aria-label={searchPlaceholder} aria-controls={listId} aria-activedescendant={activeId} autoComplete="off" spellCheck={false} value={query} onChange={event => { setQuery(event.target.value); setActiveValue(null) }} placeholder={searchPlaceholder} className="min-h-11 w-full rounded-control border-0 bg-transparent py-2 pr-3 pl-9 text-sm placeholder:text-muted focus:outline-none" /></div>}
      <div ref={list} id={listId} role="listbox" aria-label={t.select.options(label)} className="relative min-h-0 overflow-y-auto overscroll-contain p-1.5">
        {filtered.map(option => <OptionRow key={option.value} id={optionId(option)} option={option} selected={option.value === value} active={option.value === active?.value}
          onActivate={() => setActiveValue(option.value)} onChoose={() => choose(option)} />)}
        {!filtered.length && <p role="status" className="px-3 py-5 text-center text-sm text-muted">{emptyMessage}</p>}
      </div>
    </div>
  </div>
}
