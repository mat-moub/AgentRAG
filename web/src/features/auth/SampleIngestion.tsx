import { useEffect, useState } from 'react'
import type { IngestionProgress as Progress } from '../../api'
import { useI18n } from '../../i18n'
import { IngestionProgress } from '../documents/IngestionProgress'
import { recordIngestionProgress } from '../documents/ingestionTiming'
import type { IngestionTiming } from '../documents/ingestionTiming'
import { useVisible } from './motion'

const sampleTotal = 1816

interface IngestionDemo {
  startedAt: number; now: number; progress: Progress; timing: IngestionTiming
  advance: { count: number; added: number }; until: number; waited: boolean
}

/**
 * The run as the card first shows it: already split and a fifth indexed (22 %), at the pace of the simulated batches
 * (about 180 passages a second), so the ring, the time left and the pace are filled from the first frame. The card
 * stays on it with reduced motion and in tests, and every loop starts from it again.
 */
function startIngestion(now: number): IngestionDemo {
  return {
    startedAt: now - 4000, now, progress: { stage: 'embedding', completedChunks: 364, totalChunks: sampleTotal },
    timing: { startedAt: now - 2000, waits: [] }, advance: { count: 0, added: 0 }, until: now + 500, waited: false,
  }
}

/**
 * One step of the simulated run, every quarter of a second: batches of passages, one pause asked by the embedding
 * service (finished passages are kept), saving, then it starts again.
 */
function stepIngestion(demo: IngestionDemo, now: number): IngestionDemo {
  const next = { ...demo, now, timing: { ...demo.timing, waits: demo.timing.waits.map(wait => ({ ...wait })) } }
  const progress = demo.progress
  const record = (update: Progress) => { recordIngestionProgress(next.timing, update, now); next.progress = update }
  if (progress.stage === 'rateLimited') { if (now >= demo.until) { record({ ...progress, stage: 'embedding', retryAt: null }); next.until = now + 500 } }
  else if (progress.stage === 'saving') { if (now >= demo.until + 2500) return startIngestion(now) }
  else if (now >= demo.until) {
    const added = Math.min(sampleTotal - progress.completedChunks, 70 + Math.floor(Math.random() * 40))
    const completedChunks = progress.completedChunks + added
    next.advance = { count: demo.advance.count + 1, added }
    if (completedChunks >= sampleTotal) { record({ stage: 'saving', completedChunks, totalChunks: sampleTotal }); next.until = now + 1500 }
    else if (!demo.waited && completedChunks > sampleTotal * 0.55) {
      record({ stage: 'rateLimited', completedChunks, totalChunks: sampleTotal, retryAt: new Date(now + 3000).toISOString(), retryAttempt: 1 })
      next.until = now + 3000; next.waited = true
    } else { record({ stage: 'embedding', completedChunks, totalChunks: sampleTotal }); next.until = now + 500 }
  }
  return next
}

/** The real indexing card, running a simulated document while it is on screen; paused mid-run otherwise. */
export function SampleIngestion() {
  const { t } = useI18n()
  const [ref, playing] = useVisible<HTMLDivElement>()
  const [demo, setDemo] = useState(() => startIngestion(Date.now()))
  useEffect(() => {
    if (!playing) return
    let current = startIngestion(Date.now())
    const timer = window.setInterval(() => { current = stepIngestion(current, Date.now()); setDemo(current) }, 250)
    return () => window.clearInterval(timer)
  }, [playing])
  return <div ref={ref} className="rounded-panel border border-line bg-surface p-5 sm:p-6">
    <IngestionProgress title={t.landing.story.fileName} progress={demo.progress} timing={demo.timing} now={demo.now} startedAt={demo.startedAt} advance={demo.advance} note={false} />
  </div>
}
