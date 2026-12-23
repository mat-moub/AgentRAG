import { ProgressRing } from '../../../components/ProgressRing'
import { useI18n } from '../../../i18n'
import { documentColors } from '../../workspace/passageMap'
import { clusterPoints } from '../samplePassages'
import { answerScene, indexedPercent, mapScene } from './useStory'
import type { StoryPosition } from './useStory'

// The passages of the new document (first cluster, blue as in the Explore demo) and of the two already in the library.
const points = clusterPoints(18, 4, 3)
// The two passages the answer cites: the first point of the first two texts of the new document.
const cited = [0, 1].map(text => points.findIndex(point => point.cluster === 0 && point.text === text))
// Points fill the map between these margins, in percent, as Explore fits its map to the passages.
const fit = (axis: 'x' | 'y', from: number, to: number) => {
  const values = points.map(point => point[axis])
  const min = Math.min(...values), max = Math.max(...values)
  return (value: number) => from + (value - min) / (max - min) * (to - from)
}
const fitX = fit('x', 12, 88), fitY = fit('y', 84, 16)
const dots = points.map((point, index) => ({ ...point, index, left: fitX(point.x), top: fitY(point.y) }))

/** The passage map: the library's two documents are there; the new one's passages fly in from the page. */
export function StoryMap({ position }: { position: StoryPosition }) {
  const { story } = useI18n().t.landing
  const { scene } = position
  return <div className="relative min-h-0 overflow-hidden rounded-control border border-line bg-canvas">
    <p className="eyebrow absolute top-3 left-3">{story.map}</p>
    <div className={`story-move absolute top-1 right-1 origin-top-right scale-[0.45] ${scene === mapScene ? 'opacity-100' : 'opacity-0'}`}><ProgressRing percent={indexedPercent(position)} label={story.map} /></div>
    {dots.map(dot => <StoryDot key={dot.index} dot={dot} scene={scene} />)}
  </div>
}

/** One passage. The two that the answer cites take a number while the others fade. */
function StoryDot({ dot, scene }: { dot: typeof dots[number]; scene: number }) {
  const fresh = dot.cluster === 0
  const shown = !fresh || scene >= mapScene
  const citation = cited.indexOf(dot.index)
  const answered = scene === answerScene
  const opacity = !shown ? 0 : answered && citation < 0 ? 0.3 : fresh ? 0.9 : 0.55
  const delay = scene === mapScene && fresh ? dot.index * 45 : answered ? 1300 : 0
  return <span className="story-move absolute size-2.5 -translate-x-1/2 -translate-y-1/2"
    style={{ left: `${dot.left}%`, top: `${dot.top}%`, transitionDelay: `${delay}ms` }}>
    <span className={`story-move block size-full rounded-full ${shown ? '' : '-translate-x-[180px] scale-50'} ${citation >= 0 && answered ? 'ring-1 ring-ink ring-offset-2 ring-offset-canvas' : ''}`}
      style={{ backgroundColor: documentColors[dot.cluster], opacity, transitionDelay: 'inherit' }} />
    {citation >= 0 && <span className={`story-move absolute -top-5 left-1/2 flex size-4 -translate-x-1/2 items-center justify-center rounded-full bg-accent text-[9px] font-semibold text-white ${answered ? 'opacity-100' : 'scale-50 opacity-0'}`} style={{ transitionDelay: 'inherit' }}>{citation + 1}</span>}
  </span>
}
