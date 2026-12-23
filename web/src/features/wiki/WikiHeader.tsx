import { useId } from 'react'
import { ArrowsClockwiseIcon, LinkBreakIcon, WrenchIcon } from '@phosphor-icons/react'
import { Button, Dialog, DialogFooter, Notice } from '../../components/ui'
import { wikiRunActive } from '../../api'
import type { Wiki, WikiRunMode, WikiStatus } from '../../api'
import { formatDateTime, useI18n } from '../../i18n'
import type { WikiState } from './useWiki'
import { WikiRunProgress } from './WikiRunProgress'
import { WikiRunSummary } from './WikiRunSummary'

/** The state of a wiki and its last run, and the buttons that start another. */
export function WikiHeader({ wiki, state, onRebuild }: { wiki: Wiki; state: WikiState; onRebuild: () => void }) {
  const { t } = useI18n()
  const { status, run, error, busy, start, cancel, reconnect } = state
  const limitId = useId()
  const active = wikiRunActive(run)
  return <header className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <WikiTitle wiki={wiki} status={status} />
      {wiki.canRefresh && <RunButtons wiki={wiki} active={active} busy={busy} limitId={limitId} onStart={mode => void start(mode)} onRebuild={onRebuild} />}
    </div>
    {wiki.canRefresh && wiki.nextRefreshUtc && !active && <p id={limitId} className="text-sm text-muted">{t.wiki.nextRefresh(formatDateTime(wiki.nextRefreshUtc))}</p>}
    {error && <Notice>{error}{active && <> <button type="button" className="underline underline-offset-4" onClick={reconnect}>{t.wiki.reconnect}</button></>}</Notice>}
    {run && active && <div className="flex max-w-3xl flex-col items-start gap-3"><WikiRunProgress run={run} />{wiki.canRefresh && <Button variant="secondary" busy={busy} onClick={() => void cancel()}>{t.wiki.cancelRun}</Button>}</div>}
    {run && !active && <WikiRunSummary run={run} />}
  </header>
}

function WikiTitle({ wiki, status }: { wiki: Wiki; status: WikiStatus | null }) {
  const { t } = useI18n()
  const freshness = status ? t.wiki.status(status.stalePages, status.pendingSources, status.excludedSources) : ''
  return <div><h2 className="font-display text-3xl leading-tight">{t.wiki.title(wiki.folder)}</h2>
    <p className="mt-1 text-sm text-muted">{t.wiki.pages(status?.pages ?? wiki.pages)}{freshness} · {wiki.refreshedUtc ? t.wiki.refreshed(formatDateTime(wiki.refreshedUtc)) : t.wiki.neverRefreshed}</p></div>
}

/** `limitId` names the text that says when the plan allows the next refresh. */
function RunButtons({ wiki, active, busy, limitId, onStart, onRebuild }: {
  wiki: Wiki; active: boolean; busy: boolean; limitId: string; onStart: (mode: WikiRunMode) => void; onRebuild: () => void
}) {
  const { t } = useI18n()
  const limited = !!wiki.nextRefreshUtc
  return <div className="flex flex-wrap gap-2">
    <Button busy={busy && !active} disabled={active || limited} aria-describedby={limited ? limitId : undefined} onClick={() => onStart('incremental')}><ArrowsClockwiseIcon size={18} aria-hidden />{t.wiki.refresh}</Button>
    <Button variant="secondary" disabled={active || busy || limited} aria-describedby={limited ? limitId : undefined} onClick={onRebuild}><WrenchIcon size={18} aria-hidden />{t.wiki.rebuild}</Button>
    <Button variant="secondary" disabled={active || busy} onClick={() => onStart('lint')}><LinkBreakIcon size={18} aria-hidden />{t.wiki.checkLinks}</Button>
  </div>
}

/** Confirms a rebuild, which writes every page again. */
export function RebuildDialog({ busy, onConfirm, onClose }: { busy: boolean; onConfirm: () => void; onClose: () => void }) {
  const { t } = useI18n()
  return <Dialog title={t.wiki.rebuildTitle} onClose={onClose} dismissible={!busy}>
    <p className="mb-5 text-sm leading-6 text-muted">{t.wiki.rebuildText}</p>
    <DialogFooter><Button variant="secondary" onClick={onClose} disabled={busy}>{t.common.cancel}</Button><Button busy={busy} onClick={onConfirm}>{t.wiki.rebuild}</Button></DialogFooter>
  </Dialog>
}
