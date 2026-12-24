import { LegendPopover } from '../../components/LegendPopover'
import { useI18n } from '../../i18n'
import type { Palette } from './graphPalette'
import type { GraphFilters } from './useGraphFilters'
import { kindName } from './wikiMarkdown'
import { codeKinds, functionalKinds, linkKindLabel, linkKindOrder, linkStyleOf, nodeStyleOf, shapePath, withAlpha } from './wikiGraphStyle'

/** Small SVG copy of a node shape, identical to the one on the canvas. */
function NodeGlyph({ kind, palette }: { kind: string; palette: Palette }) {
  const style = nodeStyleOf(kind)
  const colour = palette[style.token]
  const r = (kind === 'module' ? 8.5 : 7) * style.scale
  return <svg aria-hidden width="20" height="20" viewBox="0 0 20 20" className="shrink-0">
    {style.hollow
      ? <path d={shapePath(style.shape, 10, 10, r - style.strokeWidth / 2)} fill={palette['--color-surface']} stroke={colour} strokeWidth={style.strokeWidth} />
      : <path d={shapePath(style.shape, 10, 10, style.outerRing ? r - 2 : r)} fill={colour} stroke={palette['--color-surface']} strokeWidth="1.5" />}
    {style.outerRing && <path d={shapePath('circle', 10, 10, r)} fill="none" stroke={colour} strokeWidth="1.25" />}
  </svg>
}

/** Small SVG copy of a link style. */
function LinkGlyph({ kind, palette }: { kind: string; palette: Palette }) {
  const style = linkStyleOf(kind)
  const colour = withAlpha(palette[style.token], Math.max(style.alpha, 0.7))
  return <svg aria-hidden width="28" height="14" viewBox="0 0 28 14" className="shrink-0">
    <line x1="1" y1="7" x2={style.arrow ? 20 : 27} y2="7" stroke={colour} strokeWidth={Math.max(style.width, 1.25)} strokeDasharray={style.dash?.join(' ')} />
    {style.arrow > 0 && <path d={`M27 7L${27 - style.arrow - 2} ${7 - style.arrow * 0.7}L${27 - style.arrow - 2} ${7 + style.arrow * 0.7}Z`} fill={colour} />}
  </svg>
}

/**
 * A legend entry that filters the graph, drawn light like a line of a legend: small text and glyph, no outline while
 * shown. Its hit area is stretched around it. Off is told by a dashed outline, a faded glyph and a struck label, not
 * by colour alone.
 */
function LegendToggle({ pressed, onToggle, glyph, children }: { pressed: boolean; onToggle: () => void; glyph: React.ReactNode; children: React.ReactNode }) {
  return <button type="button" aria-pressed={pressed} onClick={onToggle}
    className={`relative inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2 text-xs whitespace-nowrap transition-colors after:absolute after:-inset-1 hover:bg-subtle [&_svg]:max-h-4 [&_svg]:w-auto ${pressed
      ? 'border-transparent text-ink'
      : 'border-dashed border-ink/20 text-muted'}`}>
    <span className={`flex transition ${pressed ? '' : 'opacity-35 grayscale'}`}>{glyph}</span>
    <span className={pressed ? '' : 'line-through decoration-muted/60'}>{children}</span>
  </button>
}

/** One row of the legend: a small caption, then its entries. */
function LegendRow({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return <section aria-labelledby={id} className="space-y-1">
    <h3 id={id} className="text-[11px] font-semibold tracking-wide text-muted uppercase">{title}</h3>
    <div className="-ml-2 flex flex-wrap gap-x-0.5 gap-y-1">{children}</div>
  </section>
}

/**
 * The legend and its filters wait behind a button in the corner, so the graph keeps the whole frame. A dot on the button
 * tells when filters hide part of the graph. `sources`: the documents and files behind the pages are shown too. The panel
 * is no taller than the frame of the graph (`--graph-height`), which would cut it.
 */
export function GraphLegend({ filters, palette, sources, onSourcesChange }: { filters: GraphFilters; palette: Palette; sources: boolean; onSourcesChange: (shown: boolean) => void }) {
  const { t } = useI18n()
  const nodeKinds = (list: readonly string[]) => list.map(kind => <LegendToggle key={kind} pressed={!filters.hidden.has(kind)} onToggle={() => filters.toggleKind(kind)} glyph={<NodeGlyph kind={kind} palette={palette} />}>{kindName(kind)}</LegendToggle>)
  return <LegendPopover label={t.common.legend} title={t.wiki.legend} className="top-2 right-2" marked={filters.active}
    panelClassName="w-[25rem] max-w-full max-h-[calc(var(--graph-height)-3.75rem)]">
    <div className="space-y-3">
      <label className="relative flex w-fit cursor-pointer items-center gap-2 text-xs after:absolute after:-inset-x-2 after:-inset-y-3.5"><input type="checkbox" checked={sources} onChange={e => onSourcesChange(e.target.checked)} />{t.wiki.showSources}</label>
      <LegendRow id="legend-documentation" title={t.wiki.documentation}>
        {nodeKinds(['overview', ...functionalKinds, 'source'])}
        {sources && ['document', 'code-file'].map(kind => <span key={kind} className="inline-flex h-7 items-center gap-1.5 px-2 text-xs text-muted [&_svg]:max-h-4 [&_svg]:w-auto"><NodeGlyph kind={kind} palette={palette} />{kindName(kind)}</span>)}
      </LegendRow>
      <LegendRow id="legend-code" title={t.wiki.code}>{nodeKinds(codeKinds)}</LegendRow>
      <LegendRow id="legend-links" title={t.wiki.legendLinks}>
        {linkKindOrder.filter(kind => kind !== 'source' || sources).map(kind =>
          <LegendToggle key={kind} pressed={!filters.hiddenLinks.has(kind)} onToggle={() => filters.toggleLink(kind)} glyph={<LinkGlyph kind={kind} palette={palette} />}>{linkKindLabel(kind)}</LegendToggle>)}
      </LegendRow>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-line pt-2.5 text-[11px] leading-4 text-muted">
        <p>{t.wiki.legendHelp}</p>
        {filters.active && <button type="button" className="relative shrink-0 font-medium text-primary underline-offset-2 after:absolute after:-inset-3 hover:underline"
          onClick={filters.reset}>{t.wiki.resetFilters}</button>}
      </div>
    </div>
  </LegendPopover>
}
