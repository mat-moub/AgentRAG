import { useState } from 'react'

function toggled<T>(set: Set<T>, value: T) {
  const next = new Set(set)
  if (!next.delete(value)) next.add(value)
  return next
}

/** Kinds of pages and of links hidden on the graph. Everything is shown at first and after a reset. */
export function useGraphFilters() {
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [hiddenLinks, setHiddenLinks] = useState<Set<string>>(new Set())
  return {
    hidden, hiddenLinks,
    /** True when part of the graph is hidden. */
    active: hidden.size > 0 || hiddenLinks.size > 0,
    toggleKind: (kind: string) => setHidden(current => toggled(current, kind)),
    toggleLink: (kind: string) => setHiddenLinks(current => toggled(current, kind)),
    reset: () => { setHidden(new Set()); setHiddenLinks(new Set()) },
  }
}

export type GraphFilters = ReturnType<typeof useGraphFilters>
