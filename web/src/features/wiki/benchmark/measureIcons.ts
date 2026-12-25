import { BookOpenTextIcon, CoinsIcon, MagnifyingGlassIcon, TimerIcon } from '@phosphor-icons/react'
import type { Icon } from '@phosphor-icons/react'
import type { Measure } from './benchmarkMeasures'

export const measureIcons: Record<Measure, Icon> = { time: TimerIcon, searches: MagnifyingGlassIcon, tokens: BookOpenTextIcon, cost: CoinsIcon }
