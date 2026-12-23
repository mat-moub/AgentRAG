import { UserIcon } from '@phosphor-icons/react'
import Markdown from 'react-markdown'
import type { Components } from 'react-markdown'
import { Brand } from '../../components/Brand'
import type { CitedSources } from '../../api'
import { useI18n } from '../../i18n'
import { AgentSteps } from './AgentSteps'
import { AnswerSources, CitationChip } from './AnswerSources'
import { linkCitations, sourceNumber } from './citations'
import type { Message } from './useConversation'

// Answers open links in a new tab and show images as their alt text: model output never loads remote content.
// A citation of one of the answer's sources becomes a chip that opens its passage and brings it into view.
function answerComponents(answerId: number, sources: CitedSources | undefined, onOpen: (number: number) => void): Components {
  return {
    a: ({ children, href }) => {
      const cited = sourceNumber(href)
      if (cited) return <CitationChip answerId={answerId} passage={sources?.passages.find(p => p.number === Number(cited))} onOpen={onOpen} />
      return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
    },
    img: ({ alt }) => <span>{alt}</span>,
  }
}

interface ChatMessageProps {
  message: Message
  /** Opens or closes a passage the answer cites; `open` decides which. */
  onToggleSource: (number: number, open?: boolean) => void
}

/** A question of the user, or an answer with the agent's steps and the sources it cites. */
export function ChatMessage({ message, onToggleSource }: ChatMessageProps) {
  const { t } = useI18n()
  const asked = message.role === 'user'
  return <article aria-busy={message.streaming || undefined} aria-label={asked ? t.chat.yourQuestion : t.chat.answer} className="animate-enter">
    {asked ? <Question text={message.text} /> : <Answer message={message} onToggleSource={onToggleSource} />}
  </article>
}

function Question({ text }: { text: string }) {
  return <div className="ml-auto flex max-w-[95%] items-start gap-3 rounded-control bg-subtle px-4 py-3 sm:max-w-[90%]"><UserIcon size={20} className="mt-0.5 shrink-0 text-muted" aria-hidden /><p className="min-w-0 text-[15px] leading-7 whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</p></div>
}

function Answer({ message, onToggleSource }: ChatMessageProps) {
  const { t } = useI18n()
  return <div>
    <div className="mb-4 flex items-center gap-3"><Brand compact /><span className="text-sm font-semibold">Terrier</span></div>
    {message.steps?.length ? <AgentSteps steps={message.steps} researching={!!message.streaming && !message.text} /> : null}
    {message.text && <div className="answer"><Markdown skipHtml components={answerComponents(message.id, message.sources, number => onToggleSource(number, true))}>{linkCitations(message.text, message.sources)}</Markdown></div>}
    {message.incomplete && <p className="mt-3 text-xs text-muted">{t.chat.incomplete}</p>}
    {message.sources && <AnswerSources answerId={message.id} sources={message.sources} open={message.openSources ?? []} onToggle={onToggleSource} />}
  </div>
}
