import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { ArrowUpIcon, CircleNotchIcon, FileTextIcon } from '@phosphor-icons/react'
import { Button, Notice } from '../../components/ui'
import { useI18n } from '../../i18n'
import { ChatMessage } from './ChatMessage'
import { ChatWelcome } from './ChatWelcome'
import { useConversation } from './useConversation'

const finePointer = () => window.matchMedia('(pointer: fine)').matches

export function Chat({ documentCount, documentsReady, onAdd, folderId, libraryRevision, scopeLabel }: { documentCount: number; documentsReady: boolean; onAdd: () => void; folderId?: number; libraryRevision?: string; scopeLabel?: string }) {
  const { t } = useI18n()
  const ready = documentsReady && documentCount > 0
  const [input, setInput] = useState('')
  const { messages, busy, error, send, retry, toggleSource } = useConversation({ ready, folderId, libraryRevision, onSend: () => setInput('') })
  const bottom = useRef<HTMLDivElement>(null)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const writing = messages.some(message => message.streaming && message.text.length > 0)

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'instant', block: 'end' }) }, [messages, busy, error])
  useEffect(() => {
    if (!busy && messages.length > 0 && finePointer()) textarea.current?.focus()
  }, [busy, messages.length])

  // Without a mouse, Enter starts a new line: the button sends.
  function keyDown(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && finePointer()) { e.preventDefault(); void send(input) }
  }

  return <div className="flex min-h-0 flex-1 flex-col">
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 sm:px-10" role="region" aria-label={t.chat.region} tabIndex={0}>
      <div className="mx-auto flex min-h-full max-w-2xl flex-col">
        {messages.length === 0 ? <ChatWelcome documentCount={documentCount} documentsReady={documentsReady} onAdd={onAdd} onAsk={question => void send(question)} />
          : <div className="space-y-9 py-7 sm:space-y-10 sm:py-10" role="log" aria-label={t.chat.messages} aria-live="polite" aria-relevant="additions text">
            {messages.filter(message => message.role === 'user' || message.text || message.steps?.length)
              .map(message => <ChatMessage key={message.id} message={message} onToggleSource={(number, open) => toggleSource(message.id, number, open)} />)}
          </div>}
        {busy && <p role="status" className="mb-6 flex items-center gap-2 text-sm text-muted"><CircleNotchIcon size={18} className="motion-safe:animate-spin" aria-hidden />{writing ? t.chat.writing : t.chat.searching}</p>}
        {error && <div className="mb-5"><Notice>{error}<button type="button" className="ml-2 min-h-11 underline underline-offset-4" onClick={() => void retry()} disabled={!ready}>{t.common.tryAgain}</button></Notice></div>}
        <div ref={bottom} />
      </div>
    </div>
    <div className="shrink-0 bg-canvas px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-10 sm:pb-6">
      {scopeLabel && <p className="mx-auto mb-2 max-w-2xl truncate text-xs text-muted" title={scopeLabel}>{t.chat.sources(scopeLabel)}</p>}
      <form onSubmit={e => { e.preventDefault(); void send(input) }} className="mx-auto flex max-w-2xl items-end gap-2 rounded-control border border-line bg-surface p-2 focus-within:border-accent focus-within:ring-1 focus-within:ring-accent">
        <label htmlFor="question" className="sr-only">{t.chat.questionLabel}</label>
        <textarea ref={textarea} id="question" rows={2} value={input} onChange={e => setInput(e.target.value)} onKeyDown={keyDown}
          placeholder={documentCount ? t.chat.placeholder : t.chat.placeholderEmpty} disabled={busy || !ready} className="max-h-40 min-h-12 min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-base leading-6 placeholder:text-muted focus:outline-none disabled:opacity-60" />
        <Button type="submit" aria-label={t.chat.send} title={t.chat.send} className="size-11 p-0" disabled={busy || !ready || !input.trim()}><ArrowUpIcon size={21} aria-hidden /></Button>
      </form>
      <p className="mx-auto mt-3 flex max-w-2xl items-start justify-center gap-1.5 text-center text-[11px] leading-4 text-muted"><FileTextIcon size={14} className="shrink-0" aria-hidden />{t.chat.disclaimer}</p>
    </div>
  </div>
}
