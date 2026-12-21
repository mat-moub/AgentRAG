import { WarningIcon } from '@phosphor-icons/react'
import type { Doc } from '../../api'
import { useI18n } from '../../i18n'

/** The scanned pages of a document to check against the original, and those left out because they could not be read. */
export function ScanNotes({ document, className }: { document: Doc; className: string }) {
  const { t } = useI18n()
  const doubtful = document.doubtfulPages ?? [], unreadable = document.unreadablePages ?? []
  if (doubtful.length + unreadable.length === 0) return null
  return <div className={`space-y-1 ${className}`}>
    {[doubtful.length > 0 && t.sources.doubtful(doubtful), unreadable.length > 0 && t.sources.unreadable(unreadable)].filter(note => note !== false)
      .map(note => <p key={note} className="flex items-start gap-1.5"><WarningIcon size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden />{note}</p>)}
  </div>
}
