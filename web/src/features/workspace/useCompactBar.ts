import { useEffect, useRef, useState } from 'react'
import type { UIEvent } from 'react'
import type { View } from './views'

/** On phones the brand bar shows only while the view is scrolled to its top; the view tabs and source picker stay docked. */
export function useCompactBar(view: View) {
  // The view whose scroll hid the brand bar: switching to another view brings the bar back.
  const [compactView, setCompactView] = useState<View | null>(null)
  const toggledAt = useRef(0)
  const recheck = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(recheck.current), [])
  function followScroll(event: UIEvent<HTMLElement>) {
    if (!window.matchMedia('(max-width: 1023px)').matches) return
    const target = event.target as HTMLElement
    const shownView = view
    const settle = () => {
      const top = target.scrollTop ?? 0
      // A gap between the two thresholds keeps the bar from flickering around the top.
      const next = top <= 8 ? false : top > 24 ? true : null
      if (next === null) return
      // Resizing the viewport moves the scroll position by itself: wait for the bar to finish animating, then look again.
      const wait = 350 - (Date.now() - toggledAt.current)
      window.clearTimeout(recheck.current)
      if (wait > 0) { recheck.current = window.setTimeout(settle, wait); return }
      setCompactView(current => {
        if ((current === shownView) === next) return current
        toggledAt.current = Date.now()
        return next ? shownView : null
      })
    }
    settle()
  }
  return { compact: compactView === view, followScroll }
}
