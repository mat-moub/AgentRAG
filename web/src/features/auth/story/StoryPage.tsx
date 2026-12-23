import { FilePdfIcon } from '@phosphor-icons/react'
import { useI18n } from '../../../i18n'
import { cutScene, mapScene, pageScene, questionScene } from './useStory'
import type { StoryPosition } from './useStory'

// Bars of the document page, grouped by passage: widths in percent.
const sheet = [[96, 88, 64], [92, 74], [98, 90, 52], [86, 70]]

/** The document page: its lines group into passages, then the passages leave for the map. */
export function StoryPage({ position: { scene } }: { position: StoryPosition }) {
  const { story } = useI18n().t.landing
  return <div className={`story-move absolute inset-0 rounded-control border border-line bg-canvas p-4 ${scene >= pageScene && scene < questionScene ? 'opacity-100' : 'opacity-0'} ${scene >= pageScene ? '' : 'translate-y-4'}`}>
    <p className="flex items-center gap-2 text-xs font-medium"><FilePdfIcon size={16} className="shrink-0 text-accent" aria-hidden /><span className="truncate">{story.fileName}</span></p>
    <div className="mt-4 space-y-2.5">
      {sheet.map((bars, group) => <div key={bars.join('-')} className={`story-move rounded-[4px] border-l-2 py-1 ${scene >= cutScene ? 'border-accent bg-accent/5 pl-2.5' : 'border-transparent pl-0'} ${scene >= mapScene ? 'translate-x-1/2 scale-50 opacity-0' : ''}`}
        style={{ transform: scene === cutScene ? `translateY(${group * 6}px)` : undefined, transitionDelay: `${scene >= mapScene ? group * 110 : group * 70}ms` }}>
        {bars.map(width => <span key={width} className="mt-1.5 block h-1.5 rounded-full bg-ink/15 first:mt-0" style={{ width: `${width}%` }} />)}
      </div>)}
    </div>
  </div>
}
