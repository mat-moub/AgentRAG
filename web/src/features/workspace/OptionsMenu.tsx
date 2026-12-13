import { useEffect, useId, useRef, useState } from 'react'
import { GearSixIcon, QuestionIcon, ShieldCheckIcon, SignOutIcon } from '@phosphor-icons/react'
import { Button, IconButton } from '../../components/ui'
import { LanguageSelect } from '../../components/LanguageSelect'
import { useI18n } from '../../i18n'
import { UsageSummary } from '../usage/UsageSummary'

/**
 * The gear menu of the workspace: interface language, usage, administration for admins, help and sign-out. A disclosure
 * rather than an ARIA menu, because it holds a language picker; it closes on Escape, on a click outside and once an
 * action is chosen.
 */
export function OptionsMenu({ onHelp, onLogout, onAdmin }: { onHelp: () => void; onLogout: () => void; onAdmin?: () => void }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const languageId = useId()

  useEffect(() => {
    if (!open) return
    // The language list is a top-layer popover but stays inside this element, so picking a language keeps the menu open.
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  function close(refocus = false) {
    setOpen(false)
    if (refocus) root.current?.querySelector<HTMLButtonElement>('[aria-controls], [aria-expanded]')?.focus()
  }

  // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- Escape bubbling from the controls inside closes the menu
  return <div ref={root} className="relative" onKeyDown={event => { if (event.key === 'Escape' && open && !event.defaultPrevented) { event.preventDefault(); close(true) } }}>
    <IconButton label={t.workspace.options} aria-expanded={open} aria-controls={open ? panelId : undefined}
      className={open ? 'bg-subtle text-ink' : ''} onClick={() => setOpen(value => !value)}>
      <GearSixIcon size={22} className={`transition-transform duration-200 motion-reduce:transition-none ${open ? 'rotate-45' : ''}`} />
    </IconButton>
    {open && <div id={panelId} role="group" aria-label={t.workspace.options}
      className="absolute top-full right-0 z-40 mt-1 w-[min(18rem,calc(100vw-1.5rem))] animate-enter lg:w-64 rounded-panel border border-line bg-surface p-2 shadow-[0_8px_28px_rgb(37_39_36/12%)]">
      <div className="space-y-2 px-2 pt-2 pb-3">
        <label htmlFor={languageId} className="block text-xs font-medium text-muted">{t.common.language}</label>
        <LanguageSelect id={languageId} className="w-auto" />
      </div>
      <div className="border-t border-line px-2 pt-3 pb-3"><UsageSummary /></div>
      <div className="border-t border-line pt-1">
        {onAdmin && <Button variant="ghost" className="w-full justify-start" onClick={() => { close(); onAdmin() }}><ShieldCheckIcon size={19} aria-hidden />{t.admin.open}</Button>}
        <Button variant="ghost" className="w-full justify-start" aria-haspopup="dialog" onClick={() => { close(); onHelp() }}><QuestionIcon size={19} aria-hidden />{t.workspace.aboutHelp}</Button>
        <Button variant="ghost" className="w-full justify-start" onClick={() => { close(); onLogout() }}><SignOutIcon size={19} aria-hidden />{t.workspace.signOut}</Button>
      </div>
    </div>}
  </div>
}
