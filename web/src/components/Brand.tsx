/** The Terrier Hub mark: the head of Terrier, the mascot, on a light terracotta disc, and the wordmark. `compact` keeps only the head. */
export function Brand({ compact = false }: { compact?: boolean }) {
  return <span className="inline-flex shrink-0 items-center gap-2.5" aria-label="Terrier Hub">
    <img src={`${import.meta.env.BASE_URL}brand/mark.png`} alt="" aria-hidden="true" width="40" height="40" className="size-10 object-contain" />
    {!compact && <span className="text-[23px] font-semibold tracking-[-0.055em]">Terrier Hub</span>}
  </span>
}
