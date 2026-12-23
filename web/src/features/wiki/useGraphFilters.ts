import { useState } from 'react'

const sameSet = (set: Set<string>, list: readonly string[]) => set.size === list.length && list.every(item => set.has(item))

function toggled<T>(set: Set<T>, value: T) {
  const next = new Set(set)
  if (!next.delete(value)) next.add(value)
  return next
}

/** Kinds of pages hidden and kinds of links shown on the map. `initialLinks` are the links shown at first and after a reset. */
export function useGraphFilters(initialLinks: readonly string[]) {
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [shownLinks, setShownLinks] = useState<Set<string>>(() => new Set(initialLinks))
  return {
    hidden, shownLinks,
    /** True when the filters differ from the initial ones. */
    active: hidden.size > 0 || !sameSet(shownLinks, initialLinks),
    toggleKind: (kind: string) => setHidden(current => toggled(current, kind)),
    toggleLink: (kind: string) => setShownLinks(current => toggled(current, kind)),
    reset: () => { setHidden(new Set()); setShownLinks(new Set(initialLinks)) },
  }
}

export type GraphFilters = ReturnType<typeof useGraphFilters>
