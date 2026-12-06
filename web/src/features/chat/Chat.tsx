import { useEffect, useRef, useState } from 'react'
import type { SubmitEvent } from 'react'
import { ArrowRightIcon, ArrowUpIcon, CircleNotchIcon, FileTextIcon, PlusIcon, UserIcon } from '@phosphor-icons/react'
import Markdown from 'react-markdown'
import type { Components } from 'react-markdown'
import { Brand } from '../../components/Brand'
import { Mascot } from '../../components/Mascot'
import { Button, Notice } from '../../components/ui'
import * as api from '../../api'
import { useI18n } from '../../i18n'
import { AgentSteps } from './AgentSteps'
import { mergeStep } from './steps'
import { AnswerSources, CitationChip } from './AnswerSources'
import { linkCitations, sourceNumber } from './citations'

// Answers open links in a new tab and show images as their alt text: model output never loads remote content.
// A citation of one of the answer's sources becomes a chip that opens its passage and brings it into view.
function answerComponents(answerId: number, sources: api.CitedSources | undefined, onOpen: (number: number) => void): Components {
  return {
    a: ({ children, href }) => {
      const cited = sourceNumber(href)
      if (cited) return <CitationChip answerId={answerId} passage={sources?.passages.find(p => p.number === Number(cited))} onOpen={onOpen} />
      return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
    },
    img: ({ alt }) => <span>{alt}</span>,
  }
}

interface Message {
  id: number; role: 'user' | 'assistant'; text: string; streaming?: boolean; incomplete?: boolean; sources?: api.CitedSources
  /** The agent's tool calls while it answered. */
  steps?: api.ChatStep[]
  /** Numbers of the cited passages the user opened. */
  openSources?: number[]
}

export function Chat({ documentCount, documentsReady, onAdd, folderId, libraryRevision, scopeLabel }: { documentCount: number; documentsReady: boolean; onAdd: () => void; folderId?: number; libraryRevision?: string; scopeLabel?: string }) {
  const { t } = useI18n()
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState('')
  const bottom = useRef<HTMLDivElement>(null)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const sending = useRef(false)
  const nextId = useRef(0)
  const request = useRef<AbortController | null>(null)
  const ready = documentsReady && documentCount > 0
  const writing = messages.some(message => message.streaming && message.text.length > 0)

  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'instant', block: 'end' }) }, [messages, busy, error])
  useEffect(() => {
    if (!busy && messages.length > 0 && window.matchMedia('(pointer: fine)').matches) textarea.current?.focus()
  }, [busy, messages.length])

  async function send(text: string, retrying = false) {
    const question = text.trim()
    if (!question || sending.current || !ready) return
    // Only completed exchanges become context; failed replies and retries stay out.
    const history: api.ChatMessage[] = []
    for (let index = 1; index < messages.length; index++) {
      const previous = messages[index - 1]
      const reply = messages[index]
      if (previous.role === 'user' && reply.role === 'assistant' && reply.text && !reply.streaming && !reply.incomplete) {
        history.push({ role: 'user', content: previous.text }, { role: 'assistant', content: reply.text })
      }
    }
    sending.current = true
    setBusy(true); setError(''); setRetry(''); setInput('')
    const userId = nextId.current++
    const replyId = nextId.current++
    const controller = new AbortController()
    request.current = controller
    setMessages(current => {
      const previous = retrying && current.at(-1)?.incomplete ? current.slice(0, -1) : current
      return [...previous, ...(!retrying ? [{ id: userId, role: 'user' as const, text: question }] : []),
        { id: replyId, role: 'assistant', text: '', streaming: true }]
    })
    try {
      await api.chat(question, delta => {
        if (!controller.signal.aborted)
          setMessages(current => current.map(message => message.id === replyId ? { ...message, text: message.text + delta } : message))
      }, {
        signal: controller.signal, history, folderId, libraryRevision, onStep: step => {
          if (!controller.signal.aborted)
            setMessages(current => current.map(message => message.id === replyId ? { ...message, steps: mergeStep(message.steps, step) } : message))
        }, onSources: sources => {
          if (!controller.signal.aborted)
            setMessages(current => current.map(message => message.id === replyId ? { ...message, sources } : message))
        },
      })
      if (!controller.signal.aborted)
        setMessages(current => current.map(message => message.id === replyId ? { ...message, streaming: false } : message))
    } catch (e) {
      if (!controller.signal.aborted) {
        setMessages(current => current.flatMap(message => message.id !== replyId ? [message]
          : message.text ? [{ ...message, streaming: false, incomplete: true }] : []))
        setError(api.errorMessage(e)); setRetry(question)
      }
    } finally { sending.current = false; if (!controller.signal.aborted) setBusy(false) }
  }

  function toggleSource(answerId: number, number: number, open?: boolean) {
    setMessages(current => current.map(message => {
      if (message.id !== answerId) return message
      const opened = message.openSources ?? []
      const show = open ?? !opened.includes(number)
      return { ...message, openSources: show ? [...new Set([...opened, number])] : opened.filter(n => n !== number) }
    }))
  }

  function submit(e: SubmitEvent<HTMLFormElement>) { e.preventDefault(); void send(input) }

  return <div className="flex min-h-0 flex-1 flex-col">
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 sm:px-10" role="region" aria-label={t.chat.region} tabIndex={0}>
      <div className="mx-auto flex min-h-full max-w-2xl flex-col">
        {messages.length === 0 ? <div className="flex flex-1 flex-col justify-center py-10 sm:py-16">
          <Mascot scene={documentsReady && !documentCount ? 'dig' : 'sniff'} className="mb-5 w-24 sm:mb-6 sm:w-36" />
          <p className="eyebrow mb-5">{t.chat.eyebrow}</p>
          <h1 className="font-display text-[clamp(2.4rem,7vw,3.5rem)] leading-[1.08] tracking-[-0.025em]">{t.chat.title}<br />{t.chat.titleLine2}</h1>
          <p className="mt-5 max-w-md text-[15px] leading-7 text-muted">{!documentsReady ? t.chat.loadingDocuments : documentCount ? t.chat.askInYourWords : t.chat.startWithDocument}</p>
          {!documentCount ? <div className="mt-7"><Button onClick={onAdd} disabled={!documentsReady}><PlusIcon size={18} aria-hidden />{t.chat.addFirst}</Button></div>
            : <div className="mt-8 max-w-md divide-y divide-line border-y border-line">{t.chat.suggestions.map(question => <button key={question} className="flex min-h-14 w-full items-center justify-between gap-4 py-3 text-left text-sm transition-colors hover:text-accent disabled:opacity-50" disabled={!ready} onClick={() => void send(question)}>{question}<ArrowRightIcon size={18} className="shrink-0" aria-hidden /></button>)}</div>}
        </div> : <div className="space-y-9 py-7 sm:space-y-10 sm:py-10" role="log" aria-label={t.chat.messages} aria-live="polite" aria-relevant="additions text">
          {messages.filter(message => message.role === 'user' || message.text || message.steps?.length).map(message => <article key={message.id} aria-busy={message.streaming || undefined} aria-label={message.role === 'user' ? t.chat.yourQuestion : t.chat.answer} className="animate-enter">
            {message.role === 'user' ? <div className="ml-auto flex max-w-[95%] items-start gap-3 rounded-control bg-subtle px-4 py-3 sm:max-w-[90%]"><UserIcon size={20} className="mt-0.5 shrink-0 text-muted" aria-hidden /><p className="min-w-0 text-[15px] leading-7 whitespace-pre-wrap [overflow-wrap:anywhere]">{message.text}</p></div>
              : <div><div className="mb-4 flex items-center gap-3"><Brand compact /><span className="text-sm font-semibold">Terrier</span></div>{message.steps?.length ? <AgentSteps steps={message.steps} researching={!!message.streaming && !message.text} /> : null}{message.text && <div className="answer"><Markdown skipHtml components={answerComponents(message.id, message.sources, number => toggleSource(message.id, number, true))}>{linkCitations(message.text, message.sources)}</Markdown></div>}{message.incomplete && <p className="mt-3 text-xs text-muted">{t.chat.incomplete}</p>}{message.sources && <AnswerSources answerId={message.id} sources={message.sources} open={message.openSources ?? []} onToggle={number => toggleSource(message.id, number)} />}</div>}
          </article>)}
        </div>}
        {busy && <p role="status" className="mb-6 flex items-center gap-2 text-sm text-muted"><CircleNotchIcon size={18} className="motion-safe:animate-spin" aria-hidden />{writing ? t.chat.writing : t.chat.searching}</p>}
        {error && <div className="mb-5"><Notice>{error}<button type="button" className="ml-2 min-h-11 underline underline-offset-4" onClick={() => void send(retry, true)} disabled={!ready}>{t.common.tryAgain}</button></Notice></div>}
        <div ref={bottom} />
      </div>
    </div>
    <div className="shrink-0 bg-canvas px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-10 sm:pb-6">
      {scopeLabel && <p className="mx-auto mb-2 max-w-2xl truncate text-xs text-muted" title={scopeLabel}>{t.chat.sources(scopeLabel)}</p>}
      <form onSubmit={submit} className="mx-auto flex max-w-2xl items-end gap-2 rounded-control border border-line bg-surface p-2 focus-within:border-accent focus-within:ring-1 focus-within:ring-accent">
        <label htmlFor="question" className="sr-only">{t.chat.questionLabel}</label>
        <textarea ref={textarea} id="question" rows={2} value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); void send(input) }
        }} placeholder={documentCount ? t.chat.placeholder : t.chat.placeholderEmpty} disabled={busy || !ready} className="max-h-40 min-h-12 min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-base leading-6 placeholder:text-muted focus:outline-none disabled:opacity-60" />
        <Button type="submit" aria-label={t.chat.send} title={t.chat.send} className="size-11 p-0" disabled={busy || !ready || !input.trim()}><ArrowUpIcon size={21} aria-hidden /></Button>
      </form>
      <p className="mx-auto mt-3 flex max-w-2xl items-start justify-center gap-1.5 text-center text-[11px] leading-4 text-muted"><FileTextIcon size={14} className="shrink-0" aria-hidden />{t.chat.disclaimer}</p>
    </div>
  </div>
}
