import { useEffect, useRef, useState } from 'react'
import * as api from '../../api'
import { mergeStep } from './steps'

export interface Message {
  id: number; role: 'user' | 'assistant'; text: string; streaming?: boolean; incomplete?: boolean; sources?: api.CitedSources
  /** The agent's tool calls while it answered. */
  steps?: api.ChatStep[]
  /** Numbers of the cited passages the user opened. */
  openSources?: number[]
}

/** The completed exchanges, given to the agent as context: failed replies and retries stay out. */
function completedExchanges(messages: Message[]) {
  const history: api.ChatMessage[] = []
  for (let index = 1; index < messages.length; index++) {
    const previous = messages[index - 1]
    const reply = messages[index]
    if (previous.role === 'user' && reply.role === 'assistant' && reply.text && !reply.streaming && !reply.incomplete) {
      history.push({ role: 'user', content: previous.text }, { role: 'assistant', content: reply.text })
    }
  }
  return history
}

/** The messages of a conversation and the sending of a question. `ready`: there are documents to search; `onSend` runs once a question leaves. */
export function useConversation({ ready, folderId, libraryRevision, onSend }: { ready: boolean; folderId?: number; libraryRevision?: string; onSend: () => void }) {
  const [messages, setMessages] = useState<Message[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState('')
  const sending = useRef(false)
  const nextId = useRef(0)
  const request = useRef<AbortController | null>(null)

  useEffect(() => () => request.current?.abort(), [])

  async function send(text: string, retrying = false) {
    const question = text.trim()
    if (!question || sending.current || !ready) return
    const history = completedExchanges(messages)
    sending.current = true
    setBusy(true); setError(''); setRetry(''); onSend()
    const userId = nextId.current++
    const replyId = nextId.current++
    const controller = new AbortController()
    request.current = controller
    const updateReply = (change: (reply: Message) => Partial<Message>) => {
      if (!controller.signal.aborted)
        setMessages(current => current.map(message => message.id === replyId ? { ...message, ...change(message) } : message))
    }
    setMessages(current => {
      const previous = retrying && current.at(-1)?.incomplete ? current.slice(0, -1) : current
      return [...previous, ...(!retrying ? [{ id: userId, role: 'user' as const, text: question }] : []),
        { id: replyId, role: 'assistant', text: '', streaming: true }]
    })
    try {
      await api.chat(question, delta => updateReply(reply => ({ text: reply.text + delta })), {
        signal: controller.signal, history, folderId, libraryRevision,
        onStep: step => updateReply(reply => ({ steps: mergeStep(reply.steps, step) })),
        onSources: sources => updateReply(() => ({ sources })),
      })
      updateReply(() => ({ streaming: false }))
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

  return { messages, busy, error, send, retry: () => send(retry, true), toggleSource }
}
