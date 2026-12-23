import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { TrashIcon, UserIcon } from '@phosphor-icons/react'
import { Button, DialogFooter, Field, Notice, Select } from '../../../components/ui'
import * as api from '../../../api'
import { useI18n } from '../../../i18n'
import { ItemDialog } from './ItemDialog'
import { libraryItem } from './libraryAction'
import type { LibraryDialogProps } from './libraryAction'
import { useOperation } from './useOperation'

/** Who has access to a folder: gives, changes and removes access. */
export function ShareDialog({ action, state, onAction, onClose }: LibraryDialogProps) {
  const { t } = useI18n()
  const item = libraryItem(action, state)
  const { busy, error, setError, run, close } = useOperation(state, onClose)
  const [members, setMembers] = useState<api.FolderMember[]>([])
  const [loading, setLoading] = useState(true)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('read')
  const folderId = item.folder?.id
  useEffect(() => {
    if (!folderId) return
    const controller = new AbortController()
    api.listMembers(folderId, controller.signal).then(result => { if (!controller.signal.aborted) setMembers(result) }).catch(e => { if (!controller.signal.aborted) setError(api.errorMessage(e)) }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [folderId, setError])

  /** Changes the access to the folder and shows its members again; the dialog stays open for the next change. */
  const update = (operation: (id: number) => Promise<unknown>) => {
    if (folderId === undefined) return
    void run(() => operation(folderId), async () => { setMembers(await api.listMembers(folderId)); setEmail('') })
  }

  return <ItemDialog item={item} title={t.library.shareTitle(item.title)} description={t.library.shareDescription} onClose={close} onDismiss={onClose} dismissible={!busy}>
    <form className="space-y-3" onSubmit={e => { e.preventDefault(); update(id => api.addMember(id, email.trim(), role)) }}>
      <Field label={t.library.memberEmail} type="email" autoFocus required value={email} onChange={e => setEmail(e.target.value)} disabled={busy} />
      <div className="flex flex-col gap-3 sm:flex-row">
        <fieldset disabled={busy} className="grid min-w-0 flex-1 grid-cols-2 gap-0.5 rounded-control bg-subtle p-0.5"><legend className="sr-only">{t.library.access}</legend>
          {(['read', 'write'] as const).map(value => <label key={value} className={`flex min-h-11 items-center justify-center rounded-[0.25rem] px-3 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent ${role === value ? 'bg-surface font-semibold shadow-[0_0_0_1px_var(--color-line)]' : 'cursor-pointer font-medium text-muted hover:text-ink'}`}><input type="radio" name="share-role" className="sr-only" checked={role === value} onChange={() => setRole(value)} />{value === 'read' ? t.library.read : t.library.write}</label>)}
        </fieldset>
        <Button type="submit" className="min-h-12" busy={busy} disabled={!email.trim() || loading}>{t.library.giveAccess}</Button>
      </div>
      <p className="text-[13px] leading-5 text-muted">{role === 'read' ? t.library.readDescription : t.library.writeDescription}</p>
    </form>
    <MemberList members={members} loading={loading} busy={busy} onChange={(member, next) => update(id => next === 'remove' ? api.removeMember(id, member.userId) : api.changeMember(id, member.userId, next))} />
    {error && <div className="mt-4"><Notice>{error}</Notice></div>}
    {members.length > 0 && <DialogFooter className="sm:justify-start sm:px-3 sm:py-2"><Button variant="dangerGhost" disabled={busy} onClick={() => onAction({ ...action, kind: 'stop', anchor: undefined })}>{t.library.stopSharing}</Button></DialogFooter>}
  </ItemDialog>
}

/** `onChange` receives the new role of a member, or `remove`. */
function MemberList({ members, loading, busy, onChange }: {
  members: api.FolderMember[]; loading: boolean; busy: boolean; onChange: (member: api.FolderMember, next: string) => void
}) {
  const { t } = useI18n()
  return <section className="mt-6" aria-label={t.library.members}><h3 className="pb-1 text-sm font-semibold">{t.library.peopleWithAccess}</h3>
      <div className="flex min-h-14 items-center gap-3 text-sm"><MemberBadge><UserIcon size={18} /></MemberBadge>{t.library.youOwner}</div>
      {loading ? <p role="status" className="py-2 text-sm text-muted">{t.library.loadingMembers}</p> : members.map(member => <div key={member.userId} className="flex min-h-14 items-center gap-3">
        <MemberBadge>{initials(member.email)}</MemberBadge><span className="min-w-0 flex-1 truncate text-sm" title={member.email}>{member.email}</span>
        <Select compact className="w-auto shrink-0 [&>button]:min-h-11" label={t.library.accessFor(member.email)} value={member.role} disabled={busy}
          onValueChange={next => onChange(member, next)}
          options={[{ value: 'read', label: t.library.read }, { value: 'write', label: t.library.write }, { value: 'remove', label: t.library.remove, icon: <TrashIcon size={18} /> }]} />
      </div>)}</section>
}

/** "camille.durand@…" gives CD. */
function initials(email: string) {
  return email.split('@')[0].split(/[._+-]+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join('')
}

function MemberBadge({ children }: { children: ReactNode }) {
  return <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-subtle text-xs font-semibold">{children}</span>
}
