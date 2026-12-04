import { CheckCircleIcon, CircleHalfIcon, MinusIcon } from '@phosphor-icons/react'
import { useI18n } from '../../i18n'

/** How well each approach does it, column by column: AgentRAG, word-for-word search, wiki alone, search by meaning. */
type Support = 'yes' | 'partly' | 'no'
const support: Support[][] = [
  ['yes', 'yes', 'no', 'no'], // exact words
  ['yes', 'no', 'partly', 'yes'], // meaning
  ['yes', 'no', 'yes', 'no'], // big picture
  ['yes', 'partly', 'partly', 'no'], // rule to code
  ['yes', 'yes', 'no', 'yes'], // quoted from the source
  ['yes', 'no', 'no', 'no'], // complete without reading everything
]

function Mark({ value, ours }: { value: Support; ours: boolean }) {
  const { t } = useI18n()
  const label = t.landing.why.support[value]
  if (value === 'yes') return <span className={`inline-flex ${ours ? 'text-accent' : 'text-ink/70'}`}><CheckCircleIcon size={22} weight={ours ? 'fill' : 'regular'} aria-hidden /><span className="sr-only">{label}</span></span>
  if (value === 'partly') return <span className="inline-flex text-muted"><CircleHalfIcon size={20} aria-hidden /><span className="sr-only">{label}</span></span>
  return <span className="inline-flex text-muted/60"><MinusIcon size={18} aria-hidden /><span className="sr-only">{label}</span></span>
}

/** What each way of searching can do: AgentRAG ticks every line because it combines them. */
export function FeatureComparison() {
  const { t } = useI18n()
  const why = t.landing.why
  const approaches = t.landing.approaches
  return <div>
    <div className="overflow-x-auto rounded-panel border border-line bg-surface">
      <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
        <caption className="sr-only">{why.caption}</caption>
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className="w-[38%] px-5 py-4 text-xs font-medium text-muted">{why.featureHeader}</th>
            {approaches.map((approach, index) => <th key={approach.name} scope="col" className={`px-3 py-4 text-center align-bottom ${index === 0 ? 'bg-accent/8' : ''}`}>
              <span className={`block font-semibold ${index === 0 ? 'text-accent' : ''}`}>{approach.name}</span>
              <span className="mt-0.5 block text-xs font-normal text-muted">{approach.how}</span>
            </th>)}
          </tr>
        </thead>
        <tbody>
          {why.features.map((feature, row) => <tr key={feature.title} className="border-b border-line/70 last:border-b-0">
            <th scope="row" className="px-5 py-3.5 font-normal">
              <span className="block font-medium">{feature.title}</span>
              <span className="mt-0.5 block text-xs leading-5 text-muted">{feature.example}</span>
            </th>
            {support[row].map((value, column) => <td key={approaches[column].name} className={`px-3 py-3.5 text-center ${column === 0 ? 'bg-accent/8' : ''}`}><Mark value={value} ours={column === 0} /></td>)}
          </tr>)}
        </tbody>
      </table>
    </div>
    <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
      <span className="inline-flex items-center gap-1.5"><CheckCircleIcon size={15} aria-hidden />{why.support.yes}</span>
      <span className="inline-flex items-center gap-1.5"><CircleHalfIcon size={15} aria-hidden />{why.support.partly}</span>
      <span className="inline-flex items-center gap-1.5"><MinusIcon size={15} aria-hidden />{why.support.no}</span>
      <span>{why.note}</span>
    </p>
  </div>
}
