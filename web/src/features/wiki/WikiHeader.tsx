import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowsClockwiseIcon, DotsThreeIcon, LinkBreakIcon, WrenchIcon } from '@phosphor-icons/react'
import { ActionsPanel } from '../../components/ActionsPanel'
import { Button, Dialog, DialogFooter, IconButton, Notice } from '../../components/ui'
import { wikiRunActive } from '../../api'
import type { Wiki } from '../../api'
import { formatDateTime, formatDateTimeShort, useI18n } from '../../i18n'
import type { WikiState } from './useWiki'
import { WikiRunProgress } from './WikiRunProgress'
import { WikiRunSummary } from './WikiRunSummary'

/**
 * One row for the name of the graph, the choice of view (`children`) and what can be run, then one line on its state.
 * The name is left out on phones, where the source selector right above already shows the folder.
 */
export function WikiHeader({ wiki, state, onRebuild, children }: { wiki: Wiki; state: WikiState; onRebuild: () => void; children: ReactNode }) {
  const { t } = useI18n()
  const { status, run, error, busy, cancel, reconnect } = state
  const limitId = useId()
  const active = wikiRunActive(run)
  const facts = t.wiki.pages(status?.pages ?? wiki.pages) + (status ? t.wiki.status(status.stalePages, status.pendingSources, status.excludedSources) : '')
    + ' · ' + (wiki.refreshedUtc ? t.wiki.refreshed(formatDateTimeShort(wiki.refreshedUtc)) : t.wiki.neverRefreshed)
  return <header className="space-y-2">
    <div className="flex items-center gap-2 sm:gap-3">
      <h2 title={t.wiki.title(wiki.folder)} className="sr-only min-w-0 flex-1 truncate font-display text-2xl leading-snug sm:not-sr-only sm:truncate xl:text-3xl xl:leading-snug">{t.wiki.title(wiki.folder)}</h2>
      {children}
      {wiki.canRefresh && <div className="ml-auto flex shrink-0 gap-1 sm:ml-0">
        {active ? <Button variant="secondary" busy={busy} onClick={() => void cancel()}>{t.wiki.cancelRun}</Button>
          : <RunActions wiki={wiki} state={state} limitId={limitId} onRebuild={onRebuild} />}
      </div>}
    </div>
    <WikiRunSummary run={active ? null : run} facts={facts} />
    {wiki.canRefresh && wiki.nextRefreshUtc && !active && <p id={limitId} className="text-sm leading-6 text-muted">{t.wiki.nextRefresh(formatDateTime(wiki.nextRefreshUtc))}</p>}
    {error && <Notice>{error}{active && <> <button type="button" className="underline underline-offset-4" onClick={reconnect}>{t.wiki.reconnect}</button></>}</Notice>}
    {run && active && <div className="max-w-3xl pt-2"><WikiRunProgress run={run} /></div>}
  </header>
}

/** Refresh within reach, the rarer upkeep behind a menu. `limitId` names the text that says when the plan allows the next refresh. */
function RunActions({ wiki, state: { status, busy, start }, limitId, onRebuild }: { wiki: Wiki; state: WikiState; limitId: string; onRebuild: () => void }) {
  const { t } = useI18n()
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  const limited = !!wiki.nextRefreshUtc
  const outdated = !!status && status.stalePages + status.pendingSources > 0
  function close() {
    // Leaving the menu with Tab closes it while the focus is on its way to the next control: it is not called back.
    if (document.activeElement !== document.body) menu?.focus()
    setMenu(null)
  }
  const choose = (run: () => void) => () => { close(); run() }
  return <>
    {/* The main action of the page only when some sources have changed. */}
    <Button variant={outdated ? 'primary' : 'secondary'} className="px-3 sm:px-4" aria-label={t.wiki.refresh} title={t.wiki.refresh} busy={busy} disabled={limited}
      aria-describedby={limited ? limitId : undefined} onClick={() => void start('incremental')}>
      {!busy && <ArrowsClockwiseIcon size={18} aria-hidden />}<span className="hidden sm:inline">{t.wiki.refreshShort}</span></Button>
    <IconButton label={t.wiki.moreActions} aria-haspopup="dialog" aria-expanded={!!menu} disabled={busy}
      onClick={event => { if (menu) close(); else setMenu(event.currentTarget) }}><DotsThreeIcon size={24} weight="bold" aria-hidden /></IconButton>
    {menu && <ActionsPanel title={t.wiki.title(wiki.folder)} anchor={menu} placement="below" onClose={close} groups={[[
      { key: 'rebuild', icon: <WrenchIcon size={20} aria-hidden />, label: t.wiki.rebuild, disabled: limited, onClick: choose(onRebuild) },
      { key: 'links', icon: <LinkBreakIcon size={20} aria-hidden />, label: t.wiki.checkLinks, onClick: choose(() => void start('lint')) },
    ]]} />}
  </>
}

/** Confirms a rebuild, which writes every page again. */
export function RebuildDialog({ busy, onConfirm, onClose }: { busy: boolean; onConfirm: () => void; onClose: () => void }) {
  const { t } = useI18n()
  return <Dialog title={t.wiki.rebuildTitle} onClose={onClose} dismissible={!busy}>
    <p className="mb-5 text-sm leading-6 text-muted">{t.wiki.rebuildText}</p>
    <DialogFooter><Button variant="secondary" onClick={onClose} disabled={busy}>{t.common.cancel}</Button><Button busy={busy} onClick={onConfirm}>{t.wiki.rebuild}</Button></DialogFooter>
  </Dialog>
}
