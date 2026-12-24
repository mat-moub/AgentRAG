/** The circular progress indicator shared by every long-running task: document indexing, wiki runs. `small` stands beside a few lines of text. */
export function ProgressRing({ percent, label, small = false }: { percent: number; label: string; small?: boolean }) {
  return <div className={`relative shrink-0 ${small ? 'size-18' : 'size-28'}`}>
    <progress className="sr-only" aria-label={label} max={100} value={percent} />
    <svg viewBox="0 0 112 112" className="size-full -rotate-90" aria-hidden="true">
      <circle cx="56" cy="56" r="50" fill="none" stroke="var(--color-line)" strokeWidth="4" />
      <circle cx="56" cy="56" r="50" fill="none" stroke="var(--color-accent)" strokeWidth="5" pathLength="100" strokeDasharray="100" strokeDashoffset={100 - percent} className="transition-[stroke-dashoffset] duration-[450ms] ease-out" />
    </svg>
    <span className={`absolute inset-0 flex items-center justify-center tabular-nums ${small ? 'text-base' : 'text-2xl'}`}>{percent}<span className={small ? 'ml-0.5 text-xs' : 'ml-1 text-base'}>%</span></span>
  </div>
}
