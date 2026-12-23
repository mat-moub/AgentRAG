import { useState } from 'react'
import { Button, Field } from '../../../components/ui'
import { useI18n } from '../../../i18n'

/** Adds a text typed or pasted by the user, folded away until it is needed. */
export function PasteText({ onAdd }: { onAdd: (title: string, text: string) => void }) {
  const { t } = useI18n()
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  function add() {
    if (!text.trim()) return
    onAdd(title.trim() || t.sources.pastedText, text.trim())
    setTitle(''); setText('')
  }
  return <details className="group rounded-panel border border-line bg-surface p-5">
    <summary className="cursor-pointer text-sm font-semibold">{t.sources.pasteTitle}</summary>
    <div className="mt-4 space-y-4">
      <Field label={t.documents.title} placeholder={t.documents.titlePlaceholder} maxLength={256} value={title} onChange={event => setTitle(event.target.value)} />
      <div className="space-y-2"><label htmlFor="sources-paste" className="block text-sm font-medium">{t.documents.content}</label><textarea id="sources-paste" className="field min-h-32 resize-y" rows={5} placeholder={t.documents.contentPlaceholder} value={text} onChange={event => setText(event.target.value)} /></div>
      <Button variant="secondary" disabled={!text.trim()} onClick={add}>{t.sources.pasteAdd}</Button>
    </div>
  </details>
}
