---
name: agentrag-web
description: Structure and conventions of the AgentRAG React front end (web/) — Vite 8, React 19, TypeScript, Tailwind CSS 4, feature folders (auth, chat, documents, wiki, workspace), the single API client in src/api with NDJSON streaming, session/CSRF handling, dev proxy and Docker/Nginx deployment. Use this skill for any change in web/: a new screen or component, a new API call, a hook, streaming UI, routing between panels, build/lint errors, Vite proxy or environment variables — even if the user only says "frontend", "UI", "React" or "the page".
---

# AgentRAG web (`web/`)

Mobile-first SPA in English, French and Spanish (see Interface languages). Two-space indentation, single quotes, no semicolons,
PascalCase components, camelCase helpers and hooks (`useX`).

## Layout

```
web/
  index.html, vite.config.ts      Vite + React + Tailwind plugin; dev proxy /api and /mcp → API_PROXY_TARGET (timeouts off)
  vitest.config.ts                jsdom, src/test/setup.ts
  .oxlintrc.json                  correctness/suspicious/perf + react, typescript, unicorn, import, jsx-a11y, vitest
  Dockerfile, nginx.conf.template Static image; API_UPSTREAM injected at start; buffering off for streams
  public/                         brand/, favicons, preview images (no runtime CDN)
  src/
    main.tsx, App.tsx             session bootstrap → Login or Workspace
    api/                          THE API client, one module per domain behind index.ts: client.ts (request, NDJSON, errors), endpoints and types
    index.css                     design tokens (@theme) — see agentrag-design-system
    components/                   shared primitives: ui.tsx (Button, IconButton, Field, Notice, Dialog, Select),
                                  Select.tsx (parts in select/), FolderSelect.tsx, Brand, ProgressRing,
                                  ActionsPanel (menu or sheet of actions), SiteFooter
    features/
      auth/        Login (e-mail sign-in link, Google), Landing and its demos (HeroStory, one part per file in story/)
      chat/        Chat (layout, input), useConversation (sending, retry, history scoped to library revision),
                   ChatMessage (streamed Markdown answer), ChatWelcome
      documents/   useLibrary, DocumentReader (useDocumentText), IngestionProgress, ingestionTiming
        library/     LibraryTree, LibraryManager (picks the dialog of a LibraryAction), one file per dialog, useOperation
        repository/  RepositoryDialog (picks), one file per dialog: connect, synchronise, token, disconnect
        sources/     parts of the AddSources page: useSourceQueue (list and sending), SourceRow, SourceOptions, FileDrop, PasteText
      wiki/        WikiHome (graph beside a card, list of pages), useWiki (wiki, status, runs), WikiHeader, WikiRunSummary, WikiBrowser, WikiPage, benchmark/ (with and without the graph),
                   WikiGraph (GraphCanvas, GraphLegend, graphDrawing), wikiMarkdown, wikiGraphStyle, wikiProgress
      workspace/   Workspace (layout, open pages), WorkspaceMain (views, scope), Explore (semantic map), OptionsMenu (language, usage, admin)
      usage/       UsageSummary (AI budget gauge, wikis used) shown in the options menu
      admin/       AdminPanel (accounts: type, plan, AI credit; AI cost journal), only for session.accountType "admin"
    test/          Vitest + Testing Library suites, one per flow or helper
```

## Interface languages (`src/i18n/`)

- `en.ts` is the reference dictionary and its type (`Messages`); `fr.ts` and `es.ts` must fill in every key and
  every list item (checked by `test/i18n.test.tsx`). Texts that take values are functions, which also own their
  plural rules (French: 0 and 1 are singular).
- Components read texts with `const { t } = useI18n()`; code outside components (API errors, pure helpers such
  as `formatDuration`, wiki labels) calls `messages()` at call time. Never hard-code copy in a component.
- The language is the saved choice (`localStorage` `agentrag:locale`), else the first browser language spoken,
  else English. `setLocale` updates `<html lang>` and the tab title; `LanguageSelect` sits in the sign-in header
  and in the workspace gear menu (`OptionsMenu`, with help and sign-out). Format dates and numbers with `formatDateTime`, `formatDate`,
  `formatNumber` so they follow the interface language.
- Server messages (`problem.detail`), wiki content and the public Razor pages are not translated here.

## API client rules (`src/api/`)

- Every HTTP call lives here; components never call `fetch` directly. Add the TypeScript interface next to
  the function and keep it aligned with the C# DTO (camelCase JSON).
- `request<T>()` sets JSON headers, `X-CSRF-TOKEN` for the cookie session, `credentials: 'include'`. There is no
  password or bearer token: `requestEmailLink` asks for a link, and the server page it opens signs in and returns.
- `checkResponse()` maps errors to friendly messages (never shows server HTML), dispatches
  `agentrag:unauthorized` on 401 and `agentrag:access-changed` on 403/404/stale-revision 409.
- Streaming endpoints (chat, ingest/upload, document content, repository sync, wiki run events) read
  NDJSON line by line, accept an `AbortSignal`, and ignore heartbeats. No client-side timeout timers.
- Base URL is same-origin `/api`; `VITE_API_URL` is an optional public build-time override. Never put
  secrets in `VITE_*`.

## Component conventions

- Feature components own their state; shared logic goes into hooks (`useLibrary`, `useWiki`) or pure
  helpers (`ingestionTiming.ts`, `wikiMarkdown.ts`) that are unit-tested.
- Oxlint warns above a cyclomatic complexity of 20 (each `&&`, `?:` and `??` of the JSX counts). Move a part of the
  screen to its own component, or its state to a hook; do not raise the limit.
- Use primitives from `components/ui.tsx` and `Select`/`FolderSelect` instead of native `<select>`;
  icons from `@phosphor-icons/react` (regular weight).
- Render model output with `react-markdown` without raw HTML or remote images; never fabricate citations.
- Abort in-flight requests in effect cleanups (`let active = true` / `AbortController`).
- Keep layouts mobile-first, then `sm:`/`lg:` (documents become a sidebar at 1024 px).

## Commands (from `web/`)

```bash
npm install
npm run dev      # http://127.0.0.1:5173, API on 127.0.0.1:5000
npm test         # Vitest, mocked fetch, no backend needed
npm run lint     # Oxlint --deny-warnings (rules in .oxlintrc.json)
npm run build    # tsc -b + vite build → dist/
```

Before finishing a web change run `npm run lint`, `npm test` and `npm run build`; for visible changes,
check the screen at mobile and desktop widths and attach screenshots to the PR.
