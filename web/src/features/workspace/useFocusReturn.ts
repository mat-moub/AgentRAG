import { useCallback, useRef } from 'react'

/** Gives the focus back to the control that opened a page or a dialog, once it closes. */
export function useFocusReturn() {
  const origin = useRef<HTMLElement | null>(null)
  const rememberFocus = useCallback(() => {
    const active = document.activeElement
    origin.current = active instanceof HTMLElement && !active.closest('dialog') ? active : document.querySelector<HTMLElement>('[data-open-documents]')
  }, [])
  const restoreFocus = useCallback(() => {
    window.requestAnimationFrame(() => {
      if (origin.current?.isConnected) origin.current.focus()
    })
  }, [])
  return { rememberFocus, restoreFocus }
}
