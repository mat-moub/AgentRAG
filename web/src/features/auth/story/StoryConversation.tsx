import { ArrowUpIcon, QuotesIcon } from '@phosphor-icons/react'
import { useI18n } from '../../../i18n'
import { answerScene, questionScene } from './useStory'
import type { StoryPosition } from './useStory'

/** The conversation: the question is typed, then the answer cites two passages. */
export function StoryConversation({ position: { scene, elapsed } }: { position: StoryPosition }) {
  const { story } = useI18n().t.landing
  const asking = scene === questionScene
  const answered = scene === answerScene
  const typed = asking ? story.question.slice(0, Math.max(0, Math.floor((elapsed - 250) / 42))) : ''
  return <div className={`story-move absolute inset-0 flex flex-col justify-end gap-3 ${scene >= questionScene ? 'opacity-100' : 'pointer-events-none translate-y-3 opacity-0'}`}>
    <div className={`story-move ml-auto max-w-[85%] rounded-panel bg-subtle px-3 py-2 text-xs leading-5 ${answered ? 'opacity-100' : 'translate-y-2 opacity-0'}`}>{story.question}</div>
    <div className="space-y-2 text-xs leading-5 md:text-[13px] md:leading-6">
      {story.answer.map((line, index) => <p key={line} className={`story-move ${answered ? 'opacity-100' : 'translate-y-2 opacity-0'}`} style={{ transitionDelay: answered ? `${400 + index * 550}ms` : '0ms' }}>
        {line} <span className="story-cite inline-flex size-[1.15rem] items-center justify-center rounded-full bg-accent text-[10px] font-semibold text-white align-[1px]">{index + 1}</span>
      </p>)}
      <ul className={`story-move hidden space-y-1 border-t border-line pt-2 text-[11px] text-muted md:block ${answered ? 'opacity-100' : 'opacity-0'}`} style={{ transitionDelay: answered ? '1500ms' : '0ms' }}>
        {[3, 8].map((passage, index) => <li key={passage} className="flex items-center gap-1.5"><QuotesIcon size={12} aria-hidden className="text-accent" />{index + 1} · {story.source(passage)}</li>)}
      </ul>
    </div>
    <div className="flex items-center gap-2 rounded-control border border-line bg-surface px-3 py-2 text-xs">
      <span className={`min-w-0 flex-1 truncate ${typed ? '' : 'text-muted'}`}>{asking ? typed : story.ask}{asking && <span className="story-caret ml-px inline-block h-3.5 w-px translate-y-0.5 bg-ink" />}</span>
      <span className={`flex size-6 shrink-0 items-center justify-center rounded-full transition-colors ${asking && typed.length === story.question.length ? 'bg-accent text-white' : 'bg-subtle text-muted'}`}><ArrowUpIcon size={13} aria-hidden /></span>
    </div>
  </div>
}
