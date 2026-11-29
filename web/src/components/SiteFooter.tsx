import { publicPageUrl } from '../api'
import { useI18n } from '../i18n'

const links = [
  { path: '/connect', label: 'connect' },
  { path: '/about', label: 'about' },
  { path: '/support', label: 'support' },
  { path: '/privacy', label: 'privacy' },
  { path: '/terms', label: 'terms' },
] as const

export function SiteInformationLinks({ className }: { className: string }) {
  const { t } = useI18n()
  return <>{links.map(link => <a key={link.path} href={publicPageUrl(link.path)} target="_blank" rel="noopener noreferrer" className={className}>{t.footer[link.label]}<span className="sr-only">{t.common.opensInNewTab}</span></a>)}</>
}

export function SiteFooter() {
  const { t } = useI18n()
  return <footer className="shrink-0 px-6 pb-6 text-center text-xs leading-5 text-muted sm:pb-8">
    <nav aria-label={t.footer.siteInformation} className="flex flex-wrap items-center justify-center gap-x-4">
      <SiteInformationLinks className="inline-flex min-h-11 items-center underline decoration-transparent underline-offset-4 hover:text-ink hover:decoration-current focus-visible:decoration-current" />
    </nav>
    <p><a href="https://github.com/mat-moub/AgentRAG#agentrag" target="_blank" rel="noopener noreferrer" className="underline decoration-transparent underline-offset-4 hover:text-ink hover:decoration-current focus-visible:decoration-current">{t.footer.openSource}</a> · Mathieu MOUBRI 2026</p>
  </footer>
}
