import type { ReactNode } from 'react'
import { BookOpenTextIcon, ChatCircleTextIcon, FileTextIcon, MagnifyingGlassIcon, PlusCircleIcon } from '@phosphor-icons/react'
import type { Icon } from '@phosphor-icons/react'
import { Button } from '../../components/ui'
import { useI18n } from '../../i18n'
import type { View } from './views'

/** One tab per view already offered or opened. `children` stands at the end of the bar. */
export function ViewTabs({ view, documentOpened, sourcesOpened, onShow, children }: {
  view: View; documentOpened: boolean; sourcesOpened: boolean; onShow: (view: View) => void; children?: ReactNode
}) {
  const { t } = useI18n()
  const tab = (target: View, label: string, TabIcon: Icon) =>
    <Button variant={view === target ? 'primary' : 'ghost'} className="px-3 whitespace-nowrap md:px-4" aria-label={label} title={label} aria-pressed={view === target} onClick={() => onShow(target)}><TabIcon size={18} aria-hidden /><span className="hidden md:inline">{label}</span></Button>
  return <nav aria-label={t.workspace.researchViews} className="flex items-center gap-1 border-b border-line px-3 py-2 sm:gap-2 sm:px-10">
    {tab('chat', t.workspace.conversation, ChatCircleTextIcon)}
    {tab('explore', t.workspace.explore, MagnifyingGlassIcon)}
    {tab('wiki', t.workspace.wiki, BookOpenTextIcon)}
    {documentOpened && tab('document', t.workspace.document, FileTextIcon)}
    {sourcesOpened && tab('sources', t.sources.title, PlusCircleIcon)}
    {children}
  </nav>
}
