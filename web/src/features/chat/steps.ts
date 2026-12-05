import type { ChatStep } from '../../api'

/** Adds a step to the list, or replaces the earlier event of the same tool call with its outcome. */
export function mergeStep(steps: ChatStep[] | undefined, step: ChatStep): ChatStep[] {
  const list = steps ?? []
  return list.some(s => s.id === step.id) ? list.map(s => s.id === step.id ? step : s) : [...list, step]
}
