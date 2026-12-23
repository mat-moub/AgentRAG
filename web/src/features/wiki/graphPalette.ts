import { useEffect, useState } from 'react'

/** Colours of the design tokens, by name. */
export type Palette = Record<string, string>

const fallback: Palette = {
  '--color-chart-terracotta': '#c05d3c', '--color-chart-ochre': '#c28a2c', '--color-chart-deep-teal': '#356d78', '--color-chart-teal': '#388779',
  '--color-ink': '#252724', '--color-muted': '#666862', '--color-surface': '#fdfcfb',
}
/** Reads the design tokens at runtime, so a dark colour scheme is followed. */
function readPalette(): Palette {
  const style = getComputedStyle(document.documentElement)
  return Object.fromEntries(Object.keys(fallback).map(name => [name, style.getPropertyValue(name).trim() || fallback[name]]))
}

/** The colours of the interface, read again when the colour scheme changes. */
export function usePalette() {
  const [palette, setPalette] = useState(readPalette)
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    const update = () => setPalette(readPalette())
    media?.addEventListener('change', update)
    return () => media?.removeEventListener('change', update)
  }, [])
  return palette
}
