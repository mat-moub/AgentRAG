import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import * as api from '../../../api'
import { Button, Dialog, DialogFooter, Notice, Select } from '../../../components/ui'
import { useI18n } from '../../../i18n'

/** Adds a question, or changes one: its text, what a right answer states and the document that says so. */
export function BenchmarkQuestionDialog({ wikiId, question, documents, onSaved, onClose }: {
  wikiId: number; question: api.BenchmarkQuestion | null; documents: api.Doc[]; onSaved: () => void; onClose: () => void
}) {
  const { t } = useI18n()
  const b = t.benchmark
  const id = useId()
  const [text, setText] = useState(question?.text ?? '')
  const [facts, setFacts] = useState(question?.expectedFacts.join('\n') ?? '')
  const [source, setSource] = useState(String(question?.sourceDocumentId ?? 0))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const expectedFacts = facts.split('\n').map(fact => fact.trim()).filter(Boolean)
  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setError('')
    const changes = { text, expectedFacts, sourceDocumentId: Number(source) }
    try {
      await (question ? api.updateBenchmarkQuestion(wikiId, question.id, changes) : api.addBenchmarkQuestion(wikiId, changes))
      onSaved()
    } catch (e) { setError(api.errorMessage(e)); setBusy(false) }
  }
  const label = 'block text-sm font-medium'
  // A source that is no longer listed keeps its place until another one is chosen.
  const unlisted = source !== '0' && !documents.some(document => String(document.id) === source)
  return <Dialog title={question ? b.editTitle : b.add} onClose={onClose} dismissible={!busy}>
    <form onSubmit={event => void save(event)} className="space-y-4">
      <div className="space-y-2"><label htmlFor={`${id}-text`} className={label}>{b.questionLabel}</label>
        <textarea id={`${id}-text`} className="field" rows={2} maxLength={500} required value={text} placeholder={b.questionPlaceholder} onChange={event => setText(event.target.value)} /></div>
      <div className="space-y-2"><label htmlFor={`${id}-facts`} className={label}>{b.factsLabel}</label>
        <textarea id={`${id}-facts`} className="field" rows={4} required value={facts} onChange={event => setFacts(event.target.value)} /></div>
      {documents.length > 0 && <div className="space-y-2"><label htmlFor={`${id}-source`} className={label}>{b.sourceLabel}</label>
        <Select id={`${id}-source`} label={b.sourceLabel} searchable value={source} onValueChange={setSource} options={[{ value: '0', label: b.noSource },
          ...unlisted ? [{ value: source, label: b.unlistedSource }] : [], ...documents.map(document => ({ value: String(document.id), label: document.title }))]} /></div>}
      {error && <Notice>{error}</Notice>}
      <DialogFooter><Button variant="secondary" disabled={busy} onClick={onClose}>{t.common.cancel}</Button>
        <Button type="submit" busy={busy} disabled={!text.trim() || expectedFacts.length === 0}>{b.save}</Button></DialogFooter>
    </form>
  </Dialog>
}
