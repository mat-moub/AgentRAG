export function Brand({ compact = false }: { compact?: boolean }) {
  return <span className="inline-flex shrink-0 items-center gap-2.5" aria-label="Terrier Hub">
    <span aria-hidden="true" className="brand-mark size-9" />
    {!compact && <span className="text-[23px] font-semibold tracking-[-0.055em]">Terrier Hub</span>}
  </span>
}
