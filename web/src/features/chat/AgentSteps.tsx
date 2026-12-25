import { useId, useState } from 'react'
import { BookOpenTextIcon, CaretDownIcon, CheckIcon, CircleNotchIcon, FileTextIcon, GraphIcon, MagnifyingGlassIcon, TextAaIcon, WarningIcon, WrenchIcon } from '@phosphor-icons/react'
import type { Icon } from '@phosphor-icons/react'
import type { ChatStep } from '../../api'
import { useI18n } from '../../i18n'

const icons: Record<string, Icon> = {
  grep_passages: TextAaIcon, search_knowledge_base: MagnifyingGlassIcon, read_passages: FileTextIcon,
  wiki_search: MagnifyingGlassIcon, wiki_read_page: BookOpenTextIcon, wiki_graph: GraphIcon,
}

/** One tool call; `time` is how long it took, when it was measured. */
export function StepRow({ step, time }: { step: ChatStep; time?: string }) {
  const { t } = useI18n()
  const s = t.chat.steps
  const Icon = icons[step.tool] ?? WrenchIcon
  const quoted = step.query ? `“${step.query}”` : ''
  const range = step.from != null ? s.passages(step.from, step.to ?? step.from) : ''
  const [label, detail, found] = (() => {
    switch (step.tool) {
      case 'grep_passages': return [s.grep, quoted, step.results != null ? s.found(step.results) : '']
      case 'search_knowledge_base': return [step.exhaustive ? s.exhaustive : s.search, quoted, step.results != null ? s.found(step.results) : '']
      case 'read_passages': return [s.read, [step.document, range].filter(Boolean).join(' · '), '']
      case 'wiki_search': return [s.wikiSearch, quoted, step.results != null ? s.pagesFound(step.results) : '']
      case 'wiki_read_page': return [s.wikiPage, step.page ?? '', '']
      case 'wiki_graph': return [s.wikiGraph, step.page ?? '', step.results != null ? s.linksFound(step.results) : '']
      default: return [step.tool, '', '']
    }
  })()
  return <li className="flex min-w-0 items-start gap-2.5 py-1">
    <Icon size={16} className="mt-0.5 shrink-0 text-muted" aria-hidden />
    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
      <span className="font-medium text-ink">{label}</span>
      {detail && <span className="text-muted"> {detail}</span>}
      {found && <span className="text-muted"> · {found}</span>}
    </span>
    {time && <span className="shrink-0 text-muted tabular-nums">{time}</span>}
    {step.status === 'running' ? <CircleNotchIcon size={14} className="mt-1 shrink-0 text-muted motion-safe:animate-spin" aria-hidden />
      : step.status === 'done' ? <CheckIcon size={14} className="mt-1 shrink-0 text-accent" aria-hidden />
        : <WarningIcon size={14} className="mt-1 shrink-0 text-danger" aria-hidden />}
    <span className="sr-only">{s[step.status]}</span>
  </li>
}

/**
 * What the agent does while it answers: each search, wiki page and passage it reads, as it happens. The list is open
 * while the agent researches, folds to one line once the answer is being written, and can be reopened.
 */
export function AgentSteps({ steps, researching }: { steps: ChatStep[]; researching: boolean }) {
  const { t } = useI18n()
  const id = useId()
  const [expanded, setExpanded] = useState<boolean | null>(null)
  const open = expanded ?? researching
  return <div className="mb-4 text-[13px] leading-5">
    <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setExpanded(!open)}
      className="flex min-h-11 items-center gap-2 rounded-control text-muted transition-colors hover:text-ink">
      <CaretDownIcon size={14} className={`shrink-0 transition-transform motion-reduce:transition-none ${open ? '' : '-rotate-90'}`} aria-hidden />
      <span className="font-medium">{t.chat.steps.title}</span>
      <span aria-hidden>·</span>
      <span>{t.chat.steps.count(steps.length)}</span>
    </button>
    {open && <ol id={id} aria-label={t.chat.steps.title} className="ml-[7px] border-l border-line pl-4">
      {steps.map(step => <StepRow key={step.id} step={step} />)}
    </ol>}
  </div>
}
