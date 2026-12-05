import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

export const reducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Whether the landing demos can play: an observer to pause them off screen, and no request for reduced motion. */
export const canAnimate = () => typeof IntersectionObserver !== 'undefined' && !reducedMotion()

/**
 * True once the element has scrolled into view. Without IntersectionObserver (tests, old browsers) or with reduced
 * motion, content is shown at once: an animation never decides whether something can be read.
 */
export function useInView<T extends Element>() {
  const ref = useRef<T>(null)
  const [inView, setInView] = useState(() => typeof IntersectionObserver === 'undefined' || reducedMotion())
  useEffect(() => {
    if (inView || !ref.current) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setInView(true); observer.disconnect() }
    }, { threshold: 0.2 })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [inView])
  return [ref, inView] as const
}

/**
 * True while the element is on screen and the tab is visible: a looping demo plays only then, so it never runs
 * unseen. Always false where the demos do not animate (see `canAnimate`).
 */
export function useVisible<T extends Element>() {
  const ref = useRef<T>(null)
  const [onScreen, setOnScreen] = useState(false)
  const [tabVisible, setTabVisible] = useState(() => !document.hidden)
  useEffect(() => {
    if (!ref.current || !canAnimate()) return
    const observer = new IntersectionObserver(entries => setOnScreen(entries.some(entry => entry.isIntersecting)), { threshold: 0.25 })
    observer.observe(ref.current)
    const onVisibility = () => setTabVisible(!document.hidden)
    document.addEventListener('visibilitychange', onVisibility)
    return () => { observer.disconnect(); document.removeEventListener('visibilitychange', onVisibility) }
  }, [])
  return [ref, onScreen && tabVisible] as const
}

/**
 * Whether the media query matches, following its changes. False where matchMedia is missing, so a layout falls back
 * to its narrow form.
 */
export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    notify => { const media = window.matchMedia?.(query); media?.addEventListener('change', notify); return () => media?.removeEventListener('change', notify) },
    () => window.matchMedia?.(query).matches ?? false,
    () => false)
}
