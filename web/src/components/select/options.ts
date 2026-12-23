import type { ReactNode } from 'react'

export interface SelectOption {
  value: string
  label: string
  selectedLabel?: string
  /** Compact text shown on the trigger of a `compact` select (the list keeps the label). */
  short?: string
  description?: string
  keywords?: string
  icon?: ReactNode
  meta?: string
  /** Shows the selected option's icon in the accent colour, as for a shared folder. */
  accent?: boolean
  depth?: number
  disabled?: boolean
}

function normalize(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase()
}

/** The options that contain every word of the search, whatever their order, case or accents. */
export function filterOptions(options: SelectOption[], query: string) {
  const words = normalize(query).trim().split(/\s+/).filter(Boolean)
  return options.filter(option => {
    const text = normalize(`${option.label} ${option.selectedLabel ?? ''} ${option.description ?? ''} ${option.keywords ?? ''}`)
    return words.every(word => text.includes(word))
  })
}

/**
 * The option that typing a few letters leads to, looking from the one after `current` and round to the start. Typing the
 * same letter again goes to the next option that begins with it.
 */
export function matchTyped(options: SelectOption[], text: string, current: string | undefined) {
  const available = options.filter(option => !option.disabled)
  const start = available.findIndex(option => option.value === current) + 1
  const rotated = [...available.slice(start), ...available.slice(0, start)]
  const prefix = normalize(text.split('').every(character => character === text[0]) ? text[0] : text)
  return rotated.find(option => normalize(option.label).startsWith(prefix))
}
