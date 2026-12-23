import { useLayoutEffect } from 'react'
import type { RefObject } from 'react'

/** Places the panel below its trigger, or above when there is more room there, inside the visible part of the page. */
function placePanel(panel: HTMLElement, trigger: HTMLElement, minWidth: number) {
  const rect = trigger.getBoundingClientRect()
  const viewport = window.visualViewport
  const viewportTop = viewport?.offsetTop ?? 0
  const viewportLeft = viewport?.offsetLeft ?? 0
  const viewportHeight = viewport?.height ?? window.innerHeight
  const viewportWidth = viewport?.width ?? window.innerWidth
  const gap = 6, margin = 12
  const below = viewportTop + viewportHeight - rect.bottom - gap - margin
  const above = rect.top - viewportTop - gap - margin
  const upward = below < 240 && above > below
  const height = Math.max(0, Math.min(360, upward ? above : below))
  const width = Math.max(0, Math.min(Math.max(rect.width, minWidth), viewportWidth - margin * 2))
  panel.style.width = `${width}px`
  panel.style.maxHeight = `${height}px`
  panel.style.left = `${Math.max(viewportLeft + margin, Math.min(rect.left, viewportLeft + viewportWidth - width - margin))}px`
  panel.style.top = `${upward ? rect.top - gap : rect.bottom + gap}px`
  panel.style.transform = upward ? 'translateY(-100%)' : ''
}

interface PanelElements {
  root: RefObject<HTMLElement | null>
  trigger: RefObject<HTMLElement | null>
  popover: RefObject<HTMLElement | null>
  /** The search field, focused when the panel opens. */
  search: RefObject<HTMLInputElement | null>
}

/** Shows the panel in the top layer while it is expanded, keeps it beside its trigger, and closes it on a press outside. */
export function usePopoverPanel({ root, trigger, popover, search }: PanelElements, expanded: boolean, searchable: boolean, onClose: () => void) {
  useLayoutEffect(() => {
    const panel = popover.current
    if (!expanded || !panel) return
    panel.showPopover?.()
    const position = () => { if (trigger.current) placePanel(panel, trigger.current, searchable ? 300 : 180) }
    position()
    if (searchable) search.current?.focus()
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) onClose()
    }
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    window.visualViewport?.addEventListener('resize', position)
    window.visualViewport?.addEventListener('scroll', position)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(position)
    if (trigger.current) observer?.observe(trigger.current)
    return () => {
      panel.hidePopover?.()
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
      window.visualViewport?.removeEventListener('resize', position)
      window.visualViewport?.removeEventListener('scroll', position)
      observer?.disconnect()
    }
  }, [expanded, searchable, onClose, root, trigger, popover, search])
}
