import { useId, useState } from 'react'
import { CaretDownIcon, CheckCircleIcon, CircleHalfIcon, MinusIcon } from '@phosphor-icons/react'
import { useI18n } from '../../i18n'
import { useMediaQuery } from './motion'

/** How well each approach does it, column by column: Terrier Hub, word-for-word search, wiki alone, search by meaning. */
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

/**
 * A heading and its detail. On wide screens both show; on narrow ones the detail is hidden and the heading becomes a
 * button that shows it in place, since touch screens have no hover.
 */
function Detail({ title, detail, titleClassName = '', center = false }: { title: string; detail: string; titleClassName?: string; center?: boolean }) {
  const wide = useMediaQuery('(min-width: 640px)')
  const [open, setOpen] = useState(false)
  const id = useId()
  if (wide) return <>
    <span className={`block ${titleClassName}`}>{title}</span>
    <span className="mt-0.5 block text-xs leading-5 font-normal text-muted">{detail}</span>
  </>
  return <>
    <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}
      className={`inline-flex min-h-8 items-start gap-1 text-left ${center ? 'justify-center text-center' : ''} ${titleClassName}`}>
      <span>{title}</span><CaretDownIcon size={13} aria-hidden className={`mt-1 shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
    <span id={id} hidden={!open} className="mt-0.5 block text-xs leading-5 font-normal text-muted">{detail}</span>
  </>
}

/**
 * Keeps the feature column in view while the approaches scroll under it, on narrow screens only. A shadow draws its
 * edge, since collapsed borders do not follow a sticky cell.
 */
const stickyColumn = 'sticky left-0 z-10 bg-surface shadow-[inset_-1px_0_0_var(--color-line)] sm:static sm:z-auto sm:bg-transparent sm:shadow-none'

/** What each way of searching can do: Terrier Hub ticks every line because it combines them. */
export function FeatureComparison() {
  const { t, locale } = useI18n()
  const why = t.landing.why
  const approaches = t.landing.approaches
  return <div>
    {/* Positioned, so that the hidden labels of the marks stay inside the scrolling frame. On narrow screens the
        feature column stays put with two approaches beside it; the others are a horizontal scroll away. */}
    <div className="relative snap-x snap-mandatory scroll-pl-[40%] overflow-x-auto rounded-panel border border-line bg-surface sm:snap-none sm:scroll-pl-0">
      <table lang={locale} className="w-[160%] table-fixed border-collapse text-left text-sm sm:w-full sm:min-w-[40rem] sm:table-auto">
        <caption className="sr-only">{why.caption}</caption>
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className={`${stickyColumn} w-[25%] px-3 py-4 text-xs font-medium text-muted sm:w-[38%] sm:px-5`}>{why.featureHeader}</th>
            {approaches.map((approach, index) => <th key={approach.name} scope="col" className={`w-[18.75%] snap-start px-1.5 py-4 text-center align-bottom sm:w-auto sm:px-3 ${index === 0 ? 'bg-accent/8' : ''}`}>
              <Detail title={approach.name} detail={approach.how} center titleClassName={`text-[11px] leading-4 font-semibold hyphens-auto [overflow-wrap:anywhere] sm:text-sm sm:leading-5 sm:hyphens-none ${index === 0 ? 'text-accent' : ''}`} />
            </th>)}
          </tr>
        </thead>
        <tbody>
          {why.features.map((feature, row) => <tr key={feature.title} className="border-b border-line/70 last:border-b-0">
            <th scope="row" className={`${stickyColumn} px-3 py-3.5 font-normal sm:px-5`}>
              <Detail title={feature.title} detail={feature.example} titleClassName="font-medium" />
            </th>
            {support[row].map((value, column) => <td key={approaches[column].name} className={`px-1.5 py-3.5 text-center sm:px-3 ${column === 0 ? 'bg-accent/8' : ''}`}><Mark value={value} ours={column === 0} /></td>)}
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
