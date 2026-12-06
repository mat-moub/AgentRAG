import type { CSSProperties, ReactNode } from 'react'
import { FileCodeIcon, FileCsvIcon, FileMdIcon, FilePdfIcon, FileTextIcon, GitBranchIcon } from '@phosphor-icons/react'
import { useI18n } from '../i18n'

const codeExtensions = /\.(cs|ts|tsx|js|jsx|mjs|py|java|kt|go|rs|rb|php|swift|c|cc|cpp|h|hpp|sql|sh|ps1|ya?ml|json|xml|html|css|scss|vue|svelte)$/i

/** The icon of a source, from its file name: PDF, Markdown, CSV, code or text. */
export function SourceIcon({ name, size = 16, className = '' }: { name: string; size?: number; className?: string }) {
  const Icon = /\.pdf$/i.test(name) ? FilePdfIcon : /\.(md|markdown)$/i.test(name) ? FileMdIcon : /\.csv$/i.test(name) ? FileCsvIcon
    : codeExtensions.test(name) ? FileCodeIcon : FileTextIcon
  return <Icon size={size} className={`shrink-0 ${className}`} aria-hidden />
}

/** The document a group of passages comes from: its file, or the repository and path of a synchronised file. */
export function SourceHeader({ title, repository, path, className = '' }: { title: string; repository?: string | null; path?: string | null; className?: string }) {
  const name = repository ? `${repository} · ${path ?? title}` : title
  return <p className={`flex min-w-0 items-center gap-2 text-xs font-medium ${className}`} title={name}>
    {repository ? <GitBranchIcon size={16} className="shrink-0 text-accent" aria-hidden /> : <SourceIcon name={path ?? title} className="text-accent" />}
    <span className="min-w-0 truncate">{name}</span>
  </p>
}

/**
 * One passage of a document: a left rule, the passage's label, then its text. `color` draws the rule in another
 * colour, such as the document's colour on the passage map; the label then stays neutral for contrast. `large` sets
 * the text at reading size, for a passage shown on its own.
 */
export function PassageCard({ label, children, color, className = '', id, style, large = false }: {
  label: ReactNode; children: ReactNode; color?: string; className?: string; id?: string; style?: CSSProperties; large?: boolean
}) {
  return <div id={id} tabIndex={id ? -1 : undefined} style={color ? { ...style, borderLeftColor: color } : style}
    className={`rounded-control bg-surface outline-offset-2 ${large ? 'border-l-[3px] py-4 pr-5 pl-5' : 'border-l-2 py-2.5 pr-3 pl-3.5'} ${color ? '' : 'border-accent'} ${className}`}>
    <span className={`flex items-center gap-1.5 font-medium ${large ? 'text-xs' : 'text-[11px]'} ${color ? 'text-muted' : 'text-accent'}`}>{label}</span>
    <div className={`[overflow-wrap:anywhere] ${large ? 'mt-2 text-[15px] leading-7' : 'mt-1 text-sm leading-6'}`}>{children}</div>
  </div>
}

/** The lines of a code passage, without the empty line its last line end leaves. */
const codeLines = (content: string) => content.replace(/\r/g, '').replace(/\n$/, '').split('\n')

/** One passage of a code file, cut by lines: a teal rule, its line range and the numbered lines. */
export function CodePassageCard({ content, firstLine, label, className = '', id, style, large = false }: {
  content: string; firstLine: number; label?: ReactNode; className?: string; id?: string; style?: CSSProperties; large?: boolean
}) {
  const { t } = useI18n()
  return <div id={id} tabIndex={id ? -1 : undefined} style={style}
    className={`thin-scroll overflow-x-auto rounded-control border-chart-teal bg-surface outline-offset-2 ${large ? 'border-l-[3px] py-4 pr-5 pl-4' : 'border-l-2 py-2 pr-3 pl-3'} ${className}`}>
    <span className={`flex items-center gap-1.5 font-medium text-chart-deep-teal ${large ? 'text-xs' : 'text-[11px]'}`}>{label ?? t.common.lines(firstLine, firstLine + codeLines(content).length - 1)}</span>
    <CodeLines content={content} firstLine={firstLine} className={large ? 'mt-2 text-[13px] leading-6' : 'mt-1 text-[11px] leading-5'} />
  </div>
}

/**
 * The numbered lines of a code passage, without a frame. `minDigits` keeps the number column at least that wide, so
 * consecutive blocks of one file line up.
 */
export function CodeLines({ content, firstLine, className = '', minDigits = 0 }: { content: string; firstLine: number; className?: string; minDigits?: number }) {
  // Each line is keyed by its number in the file: unique, and the same from one render to the next.
  const lines = codeLines(content).map((text, offset) => ({ number: firstLine + offset, text }))
  const width = `${Math.max(minDigits, String(lines.at(-1)?.number ?? firstLine).length) + 0.5}ch`
  return <pre className={className}><code>{lines.map(({ number, text }) =>
    <span key={number} className="block whitespace-pre"><span className="mr-3 inline-block text-right text-muted select-none" style={{ width }}>{number}</span>{text}</span>)}</code></pre>
}
