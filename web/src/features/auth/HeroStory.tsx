import { PauseIcon, PlayIcon } from '@phosphor-icons/react'
import { IconButton } from '../../components/ui'
import { useI18n } from '../../i18n'
import { StoryConversation } from './story/StoryConversation'
import { StoryLibrary } from './story/StoryLibrary'
import { StoryMap } from './story/StoryMap'
import { StoryPage } from './story/StoryPage'
import { useStory } from './story/useStory'

/** The story of the landing page: a document enters the library, then answers a question. */
export function HeroStory() {
  const { t } = useI18n()
  const story = t.landing.story
  const { ref, animated, paused, togglePaused, position, ending } = useStory()
  const { scene } = position
  const step = Math.max(0, scene - 1)

  return <figure ref={ref} className="story">
    <div role="img" aria-label={t.landing.heroAlt} className="overflow-hidden rounded-panel border border-line bg-surface shadow-[0_24px_60px_-32px_rgb(37_39_36/0.35)]">
      <div className={`story-stage grid aspect-[2/3] sm:aspect-[4/3] md:aspect-[16/9] lg:grid-cols-[13rem_minmax(0,1fr)] ${scene === 0 ? 'story-reset' : ''} ${ending ? 'opacity-0' : 'opacity-100'}`}>
        <StoryLibrary position={position} />
        <div className="grid grid-cols-[minmax(0,1fr)] min-h-0 grid-rows-[3fr_2fr] gap-4 p-4 md:grid-cols-2 md:grid-rows-1 md:gap-6 md:p-6">
          <div className="relative min-h-0">
            <StoryPage position={position} />
            <StoryConversation position={position} />
          </div>
          <StoryMap position={position} />
        </div>
      </div>
    </div>
    <figcaption className="mt-4 flex items-center justify-between gap-4">
      <ol aria-hidden="true" className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
        {story.steps.map((label, index) => <li key={label} className={`flex items-center gap-1.5 transition-colors duration-500 ${index === step ? 'font-medium text-ink' : ''}`}>
          <span className={`size-1.5 rounded-full transition-colors duration-500 ${index <= step ? 'bg-accent' : 'bg-line'}`} />{label}
        </li>)}
      </ol>
      {animated && <IconButton label={paused ? story.play : story.pause} onClick={togglePaused}>{paused ? <PlayIcon size={18} /> : <PauseIcon size={18} />}</IconButton>}
    </figcaption>
  </figure>
}
