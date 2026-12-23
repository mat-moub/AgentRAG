import { FileTextIcon, GitBranchIcon } from '@phosphor-icons/react'
import { Brand } from '../../../components/Brand'
import { useI18n } from '../../../i18n'
import { documentColors } from '../../workspace/passageMap'
import { sampleRepository } from '../sampleWiki'
import { indexedPercent, mapScene, pageScene, questionScene } from './useStory'
import type { StoryPosition } from './useStory'

const passageCount = 48

/** The library, where the new document arrives. */
export function StoryLibrary({ position }: { position: StoryPosition }) {
  const { story } = useI18n().t.landing
  const { scene } = position
  return <aside className="hidden flex-col gap-4 border-r border-line bg-canvas p-5 lg:flex">
    <Brand compact />
    <p className="eyebrow mt-2">{story.documents}</p>
    <ul className="space-y-1.5 text-xs">
      <li className={`story-move flex items-center gap-2 rounded-control px-2 py-2 ${scene >= pageScene ? 'opacity-100' : '-translate-y-3 opacity-0'} ${scene >= pageScene && scene < questionScene ? 'bg-accent/10 text-accent' : ''}`}>
        <FileTextIcon size={16} aria-hidden className="shrink-0" />
        <span className="min-w-0"><span className="block truncate font-medium">{story.fileName}</span>
          <span className="block text-[11px] text-muted tabular-nums">{scene >= mapScene ? story.passages(Math.round(passageCount * indexedPercent(position) / 100)) : '…'}</span></span>
      </li>
      {story.library.map((name, index) => <li key={name} className="flex items-center gap-2 px-2 py-2">
        <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: documentColors[index + 1] }} />
        <span className="truncate">{name}</span>
      </li>)}
      {/* The repository whose code applies the documents: code is found word for word, so it has no point on the map. */}
      <li className="flex items-center gap-2 px-2 py-2 text-muted"><GitBranchIcon size={14} aria-hidden className="shrink-0" /><span className="truncate">{sampleRepository}</span></li>
    </ul>
  </aside>
}
