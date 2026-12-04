import type { WikiGraph } from '../../api'
import type { Locale } from '../../i18n'

/**
 * The example wiki of the landing page, built on the case the whole page tells: the three documents of the hero and of
 * the search demo (employee handbook, data protection policy, API guide) and the `hr-portal` repository whose code
 * applies them. Documentation pages are written in the visitor's language; code pages keep their names.
 */
export const sampleRepository = 'hr-portal'

type Label = string | readonly [en: string, fr: string, es: string]

/** A documentation page: a feature, a rule of it, or a key idea; with its typed links to other pages. */
interface DocPage { id: string; kind: 'feature' | 'rule' | 'concept'; label: Label; partOf?: string[]; related?: string[]; mentions?: string[] }
/** A code page of the repository: its module, the rules or features it applies, and what it uses. */
interface CodePage { id: string; kind: 'module' | 'component' | 'data-entity' | 'api'; label: string; module?: string; implements?: string[]; dependsOn?: string[]; mentions?: string[] }

const docs: DocPage[] = [
  // Employee handbook
  { id: 'remote-work', kind: 'feature', label: ['Remote work', 'Télétravail', 'Teletrabajo'], related: ['home-equipment', 'device-security', 'flexible-hours'] },
  { id: 'remote-3-days', kind: 'rule', label: ['Up to three remote days a week', 'Trois jours de télétravail par semaine au plus', 'Hasta tres días de teletrabajo a la semana'], partOf: ['remote-work'], mentions: ['working-week'] },
  { id: 'remote-after-trial', kind: 'rule', label: ['Remote work after the trial period', 'Télétravail après la période d’essai', 'Teletrabajo tras el periodo de prueba'], partOf: ['remote-work'], mentions: ['trial-period'] },
  { id: 'manager-agreement', kind: 'rule', label: ['Agreed with the manager', 'Accord du responsable', 'Acuerdo del responsable'], partOf: ['remote-work', 'leave-requests'], mentions: ['line-manager'] },
  { id: 'home-equipment', kind: 'feature', label: ['Home office equipment', 'Équipement du domicile', 'Equipo para trabajar en casa'], related: ['business-travel'] },
  { id: 'equipment-300', kind: 'rule', label: ['Equipment reimbursed up to €300', 'Équipement remboursé jusqu’à 300 €', 'Equipo reembolsado hasta 300 €'], partOf: ['home-equipment'] },
  { id: 'invoice-required', kind: 'rule', label: ['An invoice for every refund', 'Une facture pour tout remboursement', 'Una factura para cada reembolso'], partOf: ['home-equipment', 'business-travel'] },
  { id: 'leave-requests', kind: 'feature', label: ['Leave requests', 'Demandes de congés', 'Solicitudes de vacaciones'], related: ['flexible-hours'] },
  { id: 'leave-2-weeks', kind: 'rule', label: ['Leave asked two weeks ahead', 'Congés demandés deux semaines avant', 'Vacaciones pedidas con dos semanas'], partOf: ['leave-requests'] },
  { id: 'answer-5-days', kind: 'rule', label: ['Answer within five working days', 'Réponse sous cinq jours ouvrés', 'Respuesta en cinco días hábiles'], partOf: ['leave-requests'], mentions: ['working-days', 'line-manager'] },
  { id: 'flexible-hours', kind: 'feature', label: ['Flexible working hours', 'Horaires flexibles', 'Horario flexible'], mentions: ['working-week'] },
  { id: 'core-hours', kind: 'rule', label: ['Core hours from 10 am to 4 pm', 'Plage commune de 10 h à 16 h', 'Franja común de 10 a 16 h'], partOf: ['flexible-hours'] },
  { id: 'business-travel', kind: 'feature', label: ['Business travel and expenses', 'Déplacements et notes de frais', 'Viajes y gastos'] },
  { id: 'expenses-30-days', kind: 'rule', label: ['Expenses claimed within 30 days', 'Frais déclarés sous 30 jours', 'Gastos declarados en 30 días'], partOf: ['business-travel'] },
  { id: 'onboarding', kind: 'feature', label: ['Onboarding', 'Intégration des nouveaux arrivants', 'Acogida de nuevas incorporaciones'], related: ['access-reviews', 'home-equipment'], mentions: ['trial-period'] },
  { id: 'buddy-day-one', kind: 'rule', label: ['A buddy from day one', 'Un parrain dès le premier jour', 'Un padrino desde el primer día'], partOf: ['onboarding'] },
  // Data protection policy
  { id: 'data-requests', kind: 'feature', label: ['Personal data requests', 'Demandes sur les données personnelles', 'Solicitudes sobre datos personales'], related: ['breach-reporting', 'processor-agreements'], mentions: ['personal-data'] },
  { id: 'purpose-limitation', kind: 'rule', label: ['Kept only for its purpose', 'Conservées pour leur seule finalité', 'Conservados solo para su finalidad'], partOf: ['data-requests'], mentions: ['personal-data'] },
  { id: 'answer-one-month', kind: 'rule', label: ['Requests answered within a month', 'Réponse aux demandes sous un mois', 'Respuesta a las solicitudes en un mes'], partOf: ['data-requests'] },
  { id: 'breach-reporting', kind: 'feature', label: ['Data breach reporting', 'Signalement des violations de données', 'Notificación de brechas de datos'], mentions: ['personal-data'] },
  { id: 'breach-24h', kind: 'rule', label: ['Breach reported within 24 hours', 'Violation signalée sous 24 heures', 'Brecha comunicada en 24 horas'], partOf: ['breach-reporting'] },
  { id: 'device-security', kind: 'feature', label: ['Device security', 'Sécurité des postes', 'Seguridad de los equipos'], related: ['breach-reporting'] },
  { id: 'encrypted-laptops', kind: 'rule', label: ['Personal data on encrypted laptops only', 'Données personnelles sur postes chiffrés uniquement', 'Datos personales solo en portátiles cifrados'], partOf: ['device-security'], related: ['remote-work'], mentions: ['personal-data'] },
  { id: 'processor-agreements', kind: 'feature', label: ['Processor agreements', 'Accords de sous-traitance', 'Acuerdos con encargados'], mentions: ['data-processor'] },
  { id: 'agreement-before-transfer', kind: 'rule', label: ['An agreement before any transfer', 'Un accord avant tout transfert', 'Un acuerdo antes de cualquier transferencia'], partOf: ['processor-agreements'], mentions: ['data-processor', 'personal-data'] },
  { id: 'access-reviews', kind: 'feature', label: ['Access reviews', 'Revues des accès', 'Revisiones de acceso'], related: ['api-authentication'] },
  { id: 'role-based-access', kind: 'rule', label: ['Access granted by role', 'Accès accordé par rôle', 'Acceso concedido por rol'], partOf: ['access-reviews'], mentions: ['line-manager'] },
  { id: 'quarterly-review', kind: 'rule', label: ['Access reviewed every quarter', 'Accès revus chaque trimestre', 'Accesos revisados cada trimestre'], partOf: ['access-reviews'] },
  // API guide
  { id: 'api-authentication', kind: 'feature', label: ['API authentication', 'Authentification à l’API', 'Autenticación de la API'], related: ['rate-limiting'], mentions: ['access-token'] },
  { id: 'token-1-hour', kind: 'rule', label: ['Tokens expire after one hour', 'Jetons valables une heure', 'Tokens válidos una hora'], partOf: ['api-authentication'], mentions: ['access-token'] },
  { id: 'refresh-before-expiry', kind: 'rule', label: ['Refresh before expiry', 'Rafraîchir avant l’expiration', 'Renovar antes de que caduque'], partOf: ['api-authentication'], mentions: ['refresh-token', 'access-token'] },
  { id: 'scope-personal-data', kind: 'rule', label: ['read:customers scope for personal data', 'Portée read:customers pour les données personnelles', 'Ámbito read:customers para datos personales'], partOf: ['api-authentication'], related: ['data-requests'], mentions: ['scope', 'personal-data'] },
  { id: 'rate-limiting', kind: 'feature', label: ['Rate limits', 'Limites de débit', 'Límites de peticiones'], related: ['paginated-lists'] },
  { id: 'limit-600', kind: 'rule', label: ['600 requests a minute per client', '600 requêtes par minute et par client', '600 peticiones por minuto y cliente'], partOf: ['rate-limiting'] },
  { id: 'retry-after', kind: 'rule', label: ['Retry-After on a 429', 'Retry-After sur une réponse 429', 'Retry-After en una respuesta 429'], partOf: ['rate-limiting'] },
  { id: 'paginated-lists', kind: 'feature', label: ['Paginated lists', 'Listes paginées', 'Listados paginados'], related: ['webhooks'] },
  { id: 'next-cursor', kind: 'rule', label: ['Pass the next cursor', 'Passer le curseur next', 'Pasar el cursor next'], partOf: ['paginated-lists'] },
  { id: 'webhooks', kind: 'feature', label: ['Webhooks', 'Webhooks', 'Webhooks'], related: ['api-authentication'] },
  { id: 'verify-signature', kind: 'rule', label: ['Check the signature first', 'Vérifier d’abord la signature', 'Comprobar primero la firma'], partOf: ['webhooks'] },
  // Key ideas
  { id: 'personal-data', kind: 'concept', label: ['Personal data', 'Données personnelles', 'Datos personales'] },
  { id: 'trial-period', kind: 'concept', label: ['Trial period', 'Période d’essai', 'Periodo de prueba'] },
  { id: 'line-manager', kind: 'concept', label: ['Line manager', 'Responsable', 'Responsable'] },
  { id: 'working-days', kind: 'concept', label: ['Working days', 'Jours ouvrés', 'Días hábiles'], related: ['working-week'] },
  { id: 'working-week', kind: 'concept', label: ['Working week', 'Semaine de travail', 'Semana laboral'] },
  { id: 'access-token', kind: 'concept', label: ['Access token', 'Jeton d’accès', 'Token de acceso'], related: ['refresh-token', 'scope'] },
  { id: 'refresh-token', kind: 'concept', label: ['Refresh token', 'Jeton de rafraîchissement', 'Token de actualización'] },
  { id: 'scope', kind: 'concept', label: ['Scope', 'Portée', 'Ámbito'] },
  { id: 'data-processor', kind: 'concept', label: ['Data processor', 'Sous-traitant', 'Encargado del tratamiento'] },
]

const code: CodePage[] = [
  { id: 'src-remote-work', kind: 'module', label: 'src/remote-work' },
  { id: 'src-leave', kind: 'module', label: 'src/leave', dependsOn: ['src-people', 'src-notifications'] },
  { id: 'src-expenses', kind: 'module', label: 'src/expenses' },
  { id: 'src-people', kind: 'module', label: 'src/people' },
  { id: 'src-privacy', kind: 'module', label: 'src/privacy', dependsOn: ['src-people'] },
  { id: 'src-auth', kind: 'module', label: 'src/auth' },
  { id: 'src-api', kind: 'module', label: 'src/api', dependsOn: ['src-auth'] },
  { id: 'src-notifications', kind: 'module', label: 'src/notifications' },

  { id: 'remote-work-policy', kind: 'component', label: 'RemoteWorkPolicy.ts', module: 'src-remote-work', implements: ['remote-work', 'remote-3-days', 'remote-after-trial', 'manager-agreement'], dependsOn: ['employee', 'remote-day'], mentions: ['trial-period'] },
  { id: 'remote-calendar', kind: 'component', label: 'RemoteCalendar.tsx', module: 'src-remote-work', implements: ['remote-work'], dependsOn: ['remote-work-policy'] },
  { id: 'equipment-claim-form', kind: 'component', label: 'EquipmentClaimForm.tsx', module: 'src-expenses', implements: ['home-equipment', 'invoice-required'], dependsOn: ['expense-claim', 'receipt-upload'] },
  { id: 'receipt-upload', kind: 'component', label: 'ReceiptUpload.ts', module: 'src-expenses', implements: ['invoice-required'] },
  { id: 'expense-rules', kind: 'component', label: 'ExpenseRules.ts', module: 'src-expenses', implements: ['home-equipment', 'business-travel', 'equipment-300', 'expenses-30-days'], dependsOn: ['expense-claim'] },
  { id: 'travel-booking', kind: 'component', label: 'TravelBooking.tsx', module: 'src-expenses', implements: ['business-travel'], dependsOn: ['expense-rules'] },
  { id: 'leave-request-service', kind: 'component', label: 'LeaveRequestService.ts', module: 'src-leave', implements: ['leave-requests', 'leave-2-weeks', 'answer-5-days', 'manager-agreement'], dependsOn: ['leave-request', 'employee', 'notification-service', 'working-days-calendar'] },
  { id: 'leave-approval-page', kind: 'component', label: 'LeaveApprovalPage.tsx', module: 'src-leave', implements: ['leave-requests'], dependsOn: ['leave-request-service'] },
  { id: 'working-days-calendar', kind: 'component', label: 'WorkingDays.ts', module: 'src-leave', implements: ['answer-5-days'], mentions: ['working-days', 'working-week'] },
  { id: 'schedule-validator', kind: 'component', label: 'ScheduleValidator.ts', module: 'src-people', implements: ['core-hours', 'flexible-hours'], dependsOn: ['employee'] },
  { id: 'onboarding-checklist', kind: 'component', label: 'OnboardingChecklist.tsx', module: 'src-people', implements: ['onboarding', 'buddy-day-one'], dependsOn: ['employee', 'role-policy'] },
  { id: 'data-request-service', kind: 'component', label: 'DataRequestService.ts', module: 'src-privacy', implements: ['data-requests', 'answer-one-month'], dependsOn: ['data-request', 'personal-data-export', 'notification-service'] },
  { id: 'personal-data-export', kind: 'component', label: 'PersonalDataExport.ts', module: 'src-privacy', implements: ['data-requests'], dependsOn: ['employee', 'leave-request', 'expense-claim'] },
  { id: 'retention-job', kind: 'component', label: 'RetentionJob.ts', module: 'src-privacy', implements: ['purpose-limitation'], dependsOn: ['employee', 'leave-request', 'expense-claim', 'remote-day', 'audit-entry'], mentions: ['personal-data'] },
  { id: 'breach-report-form', kind: 'component', label: 'BreachReportForm.tsx', module: 'src-privacy', implements: ['breach-reporting', 'breach-24h'], dependsOn: ['notification-service'] },
  { id: 'device-compliance', kind: 'component', label: 'DeviceCompliance.ts', module: 'src-privacy', implements: ['encrypted-laptops', 'device-security'], dependsOn: ['employee'] },
  { id: 'processor-register', kind: 'component', label: 'ProcessorRegister.ts', module: 'src-privacy', implements: ['agreement-before-transfer'], dependsOn: ['webhook'] },
  { id: 'role-policy', kind: 'component', label: 'RolePolicy.ts', module: 'src-auth', implements: ['access-reviews', 'role-based-access', 'scope-personal-data'], mentions: ['scope', 'line-manager'] },
  { id: 'access-review-job', kind: 'component', label: 'AccessReviewJob.ts', module: 'src-auth', implements: ['quarterly-review', 'access-reviews'], dependsOn: ['role-policy', 'employee', 'notification-service'] },
  { id: 'token-service', kind: 'component', label: 'TokenService.ts', module: 'src-auth', implements: ['api-authentication', 'token-1-hour', 'refresh-before-expiry'], dependsOn: ['role-policy'], mentions: ['access-token', 'refresh-token', 'scope'] },
  { id: 'rate-limiter', kind: 'component', label: 'RateLimiter.ts', module: 'src-api', implements: ['limit-600', 'retry-after', 'rate-limiting'] },
  { id: 'cursor-pagination', kind: 'component', label: 'CursorPagination.ts', module: 'src-api', implements: ['paginated-lists', 'next-cursor'] },
  { id: 'webhook-signer', kind: 'component', label: 'WebhookSigner.ts', module: 'src-api', implements: ['webhooks', 'verify-signature'], dependsOn: ['webhook'] },
  { id: 'manager-inbox', kind: 'component', label: 'ManagerInbox.tsx', module: 'src-leave', implements: ['manager-agreement', 'answer-5-days'], dependsOn: ['leave-request-service', 'remote-work-policy', 'notification-service'], mentions: ['line-manager'] },
  { id: 'remote-quota-badge', kind: 'component', label: 'RemoteQuotaBadge.tsx', module: 'src-remote-work', implements: ['remote-3-days'], dependsOn: ['remote-work-policy', 'remote-day'] },
  { id: 'audit-log', kind: 'component', label: 'AuditLog.ts', module: 'src-privacy', implements: ['breach-24h', 'quarterly-review'], dependsOn: ['audit-entry'] },
  { id: 'notification-service', kind: 'component', label: 'NotificationService.ts', module: 'src-notifications' },
  { id: 'email-templates', kind: 'component', label: 'EmailTemplates.ts', module: 'src-notifications', dependsOn: ['notification-service'] },

  { id: 'employee', kind: 'data-entity', label: 'Employee', module: 'src-people', mentions: ['personal-data', 'line-manager', 'trial-period'] },
  { id: 'remote-day', kind: 'data-entity', label: 'RemoteDay', module: 'src-remote-work', dependsOn: ['employee'], mentions: ['working-week'] },
  { id: 'leave-request', kind: 'data-entity', label: 'LeaveRequest', module: 'src-leave', dependsOn: ['employee'], mentions: ['working-days'] },
  { id: 'expense-claim', kind: 'data-entity', label: 'ExpenseClaim', module: 'src-expenses', dependsOn: ['employee'] },
  { id: 'data-request', kind: 'data-entity', label: 'DataRequest', module: 'src-privacy', dependsOn: ['employee'], mentions: ['personal-data'] },
  { id: 'audit-entry', kind: 'data-entity', label: 'AuditEntry', module: 'src-privacy', dependsOn: ['employee'] },
  { id: 'webhook', kind: 'data-entity', label: 'Webhook', module: 'src-api', mentions: ['data-processor'] },

  { id: 'post-remote-days', kind: 'api', label: 'POST /api/remote-days', module: 'src-remote-work', implements: ['remote-work'], dependsOn: ['remote-work-policy', 'token-service'] },
  { id: 'post-leave-requests', kind: 'api', label: 'POST /api/leave-requests', module: 'src-leave', implements: ['leave-requests'], dependsOn: ['leave-request-service', 'token-service'] },
  { id: 'post-expense-claims', kind: 'api', label: 'POST /api/expense-claims', module: 'src-expenses', implements: ['home-equipment', 'business-travel'], dependsOn: ['expense-rules', 'receipt-upload'] },
  { id: 'post-data-requests', kind: 'api', label: 'POST /api/data-requests', module: 'src-privacy', implements: ['data-requests'], dependsOn: ['data-request-service'] },
  { id: 'post-token', kind: 'api', label: 'POST /api/auth/token', module: 'src-auth', implements: ['api-authentication', 'token-1-hour'], dependsOn: ['token-service'] },
  { id: 'post-refresh', kind: 'api', label: 'POST /api/auth/refresh', module: 'src-auth', implements: ['refresh-before-expiry'], dependsOn: ['token-service'] },
  { id: 'get-employees', kind: 'api', label: 'GET /api/employees', module: 'src-api', implements: ['scope-personal-data', 'next-cursor', 'paginated-lists'], dependsOn: ['rate-limiter', 'cursor-pagination', 'role-policy', 'employee'] },
  { id: 'get-remote-days', kind: 'api', label: 'GET /api/remote-days', module: 'src-remote-work', implements: ['remote-3-days'], dependsOn: ['remote-day', 'cursor-pagination'] },
  { id: 'get-my-data', kind: 'api', label: 'GET /api/me/data', module: 'src-privacy', implements: ['data-requests', 'scope-personal-data'], dependsOn: ['personal-data-export', 'role-policy'] },
  { id: 'post-webhooks', kind: 'api', label: 'POST /api/webhooks', module: 'src-api', implements: ['webhooks'], dependsOn: ['webhook-signer', 'webhook', 'rate-limiter'] },
]

const localeIndex: Record<Locale, 0 | 1 | 2> = { en: 0, fr: 1, es: 2 }
const labelIn = (label: Label, locale: Locale) => typeof label === 'string' ? label : label[localeIndex[locale]]

// Every API route is signed in and rate-limited: it goes through TokenService and RateLimiter.
const dependencies = (page: CodePage) => page.kind === 'api'
  ? [...new Set([...(page.dependsOn ?? []), 'token-service', 'rate-limiter'])]
  : page.dependsOn ?? []

function buildWiki(locale: Locale): WikiGraph {
  const edges = [
    ...docs.flatMap(page => [
      ...(page.partOf ?? []).map(target => ({ source: page.id, target, kind: 'part-of' })),
      ...(page.related ?? []).map(target => ({ source: page.id, target, kind: 'related' })),
      ...(page.mentions ?? []).map(target => ({ source: page.id, target, kind: 'mentions' })),
    ]),
    ...code.flatMap(page => [
      ...(page.module ? [{ source: page.id, target: page.module, kind: 'part-of' }] : []),
      ...(page.implements ?? []).map(target => ({ source: page.id, target, kind: 'implements' })),
      ...dependencies(page).map(target => ({ source: page.id, target, kind: 'depends-on' })),
      ...(page.mentions ?? []).map(target => ({ source: page.id, target, kind: 'mentions' })),
    ]),
  ]
  const degrees = new Map<string, number>()
  for (const edge of edges) for (const end of [edge.source, edge.target]) degrees.set(end, (degrees.get(end) ?? 0) + 1)
  const nodes = [...docs, ...code].map(page => ({ id: page.id, label: labelIn(page.label, locale), kind: page.kind, summary: null, degree: degrees.get(page.id) ?? 0 }))
  return { nodes, edges, truncated: false }
}

const wikis = new Map<Locale, WikiGraph>()
/** The example wiki, its documentation pages in the given language. The same object is returned for one language. */
export function sampleWiki(locale: Locale): WikiGraph {
  let wiki = wikis.get(locale)
  if (!wiki) { wiki = buildWiki(locale); wikis.set(locale, wiki) }
  return wiki
}

