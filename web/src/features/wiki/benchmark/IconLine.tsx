import type { ReactNode } from 'react'
import type { Icon } from '@phosphor-icons/react'

/** A short text after its icon, which says nothing more than the text. */
export function IconLine({ icon: Shape, children, className = '' }: { icon: Icon; children: ReactNode; className?: string }) {
  return <span className={`inline-flex items-start gap-1.5 ${className}`}><Shape className="mt-[0.2em] size-[1.1em] shrink-0" aria-hidden /><span className="min-w-0 break-words">{children}</span></span>
}
