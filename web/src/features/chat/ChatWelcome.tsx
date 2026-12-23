import { ArrowRightIcon, PlusIcon } from '@phosphor-icons/react'
import { Mascot } from '../../components/Mascot'
import { Button } from '../../components/ui'
import { useI18n } from '../../i18n'

/** An empty conversation: suggested questions, or the way to a first document. */
export function ChatWelcome({ documentCount, documentsReady, onAdd, onAsk }: { documentCount: number; documentsReady: boolean; onAdd: () => void; onAsk: (question: string) => void }) {
  const { t } = useI18n()
  return <div className="flex flex-1 flex-col justify-center py-10 sm:py-16">
    <Mascot scene={documentsReady && !documentCount ? 'dig' : 'sniff'} className="mb-5 w-24 sm:mb-6 sm:w-36" />
    <p className="eyebrow mb-5">{t.chat.eyebrow}</p>
    <h1 className="font-display text-[clamp(2.4rem,7vw,3.5rem)] leading-[1.08] tracking-[-0.025em]">{t.chat.title}<br />{t.chat.titleLine2}</h1>
    <p className="mt-5 max-w-md text-[15px] leading-7 text-muted">{!documentsReady ? t.chat.loadingDocuments : documentCount ? t.chat.askInYourWords : t.chat.startWithDocument}</p>
    {!documentCount ? <div className="mt-7"><Button onClick={onAdd} disabled={!documentsReady}><PlusIcon size={18} aria-hidden />{t.chat.addFirst}</Button></div>
      : <div className="mt-8 max-w-md divide-y divide-line border-y border-line">{t.chat.suggestions.map(question => <button key={question} className="flex min-h-14 w-full items-center justify-between gap-4 py-3 text-left text-sm transition-colors hover:text-accent disabled:opacity-50" disabled={!documentsReady} onClick={() => onAsk(question)}>{question}<ArrowRightIcon size={18} className="shrink-0" aria-hidden /></button>)}</div>}
  </div>
}
