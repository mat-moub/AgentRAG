---
name: agentrag-api
description: Structure and conventions of the AgentRAG ASP.NET Core API (src/AgentRag.Api) — controllers and routes, DTO records, services, EF Core data model and migrations, authentication (Identity, OAuth/OpenIddict, Google), NDJSON streaming endpoints, MCP tools and the stdio bridge. Use this skill whenever adding or changing an endpoint, a controller, a DTO, an entity, a migration, an MCP tool, an option in appsettings, or anything in Program.cs, and whenever debugging a 4xx/5xx from /api or /mcp — even if the request only says "backend", "server" or "C#".
---

# AgentRAG API (`src/AgentRag.Api`)

.NET 10, nullable enabled, implicit usings, file-scoped namespaces, four-space indentation, primary
constructors for DI, `record` DTOs, `Async` suffix on async methods.

StyleCop.Analyzers and the .NET analyzers run in every build (`Directory.Build.props`, severities in
`.editorconfig`, settings in `stylecop.json`); CI builds with `-warnaserror`. Keep the build at zero warnings;
see "Linting and analyzers" in `.agents/AGENTS.md` before suppressing anything.

## Folders

| Folder | Content |
|--------|---------|
| `Program.cs` | Composition root: DbContext (Npgsql + `UseVector`), Identity API endpoints, CORS, middleware order, and one `Add…` call per domain |
| `*Extensions.cs` | What each domain registers and validates, next to its code: `AddUsageQuotas`, `AddModelClients` (and `ModelSettings`, the `OpenAI` section), `AddLibrary`, `AddRetrieval`, `AddDocuments` (ingestion, OCR and their workers), `AddPersistentDataProtection`, `AddRepositories`, `AddWiki`, `AddAgentRagOAuth`, `AddRagMcp`; `MapSpaFallback` serves the web app |
| `Controllers/` | `[ApiController, Authorize, Route("api/...")]` classes that validate input and call a service; request and stream event records are declared at the top of the controller file, returned DTOs next to the service that builds them |
| `Services/Library/` | `LibraryAccess` (policy, `LibrarySnapshot`, `LibraryMutation`), `LibraryOverview`, `LibraryFolders`, `FolderSharing`, `LibraryDocuments` (rename, move, delete, retry), `LibraryName` |
| `Services/` | `DocumentIngestion`, `DocumentContent` (text in segments), `EmbeddingService`, `Retrieval/` (`PassageGrep`, `PassageSearch`, `DocumentReader`, `CitedSourceReader`), `RagAgentFactory` (tools in `AgentSourceTools`, `AgentWikiTools`), `DocumentTextExtractor`, `RepositoryCatalog` (list, shared with MCP), `RepositoryConnector` (connect, token, disconnect), `RepositorySyncService`, `IRepositoryHost` (`GitHubClient`, `AzureDevOpsClient`), `JsonEventStream`, `BackgroundWorkQueue` (base of the worker queues), `PassageProjection`, `PassageSampling` |
| `Services/Wiki/` | Wiki pipeline — see `agentrag-llm-wiki` |
| `Services/Usage/` | Quotas and AI costs: `UsageOptions` (plans, prices), `QuotaService` (rules), `UsageAdminService`, `AiUsageScope`, `MeteredChatClient`/`MeteredEmbeddingGenerator`, `AiUsageRecorder` |
| `Data/` | `AppDbContext` (Identity + DataProtection keys), `Entities.cs`, `WikiEntities.cs`, `Migrations/`, design-time `AppDbContextFactory` |
| `Auth/` | `OAuthExtensions` (OpenIddict server, forwarded headers, cookie protection), `OAuthSettings` |
| `Mcp/` | `RagMcpTools` (tool methods) and `RagMcpExtensions` (server registration, instructions, `/mcp` mapping) |
| `Views/`, `wwwroot/` | Razor login/link/consent/public pages and their assets |

## Endpoints

| Route | Controller | Notes |
|-------|-----------|-------|
| `/api/auth/*` | `AccountController` | cookie + CSRF (`/api/auth/session`, `/api/auth/logout`); `POST /api/auth/email-link` sends a sign-in link (always 202, rate limit `email-link`). No password endpoints: `MapIdentityApi` is not mapped |
| `/account/*`, `/connect/*`, `/.well-known/*` | `AccountController`, `OAuthController` | e-mail link sign-in (`/account/login`, `/account/email/verify`: GET shows, POST uses the link), Google sign-in and linking (signed-in session), OAuth dynamic client registration, authorize, token |
| `/api/library` | `LibraryController` | folders tree, revision hash, members/sharing (`read`/`write`) |
| `/api/documents` | `DocumentsController` | list, `ingest` & `upload` (NDJSON progress until the passages are saved; vectors follow in `DocumentIndexWorker`), `{id}/index` (retry failed indexing), `{id}/content` (NDJSON), patch, move, delete |
| `/api/repositories` | `RepositoriesController` | connect GitHub/Azure DevOps, replace token, `sync` (NDJSON), delete |
| `/api/chat`, `/api/chat/stream` | `ChatController` | JSON or NDJSON (`started`, `delta`, `completed`, `error`, heartbeat); 409 when `libraryRevision` is stale |
| `/api/explore` | `ExploreController` | passages + 2D PCA projection (≤ 500 passages) |
| `/api/wikis` | `WikiController` | CRUD, runs, run events (NDJSON), pages, search, graph, file lookup |
| `/api/wikis/{id}/benchmark` | `WikiBenchmarkController` | `questions` (CRUD, `propose`), `settings`, `estimate`, `runs` (start, list, detail, cancel): the same questions asked with and without the wiki |
| `/api/usage` | `UsageController` | the caller's plan, AI budget and spending over the rolling window, wikis used |
| `/api/admin/*` | `AdminController` | admins only (`QuotaService.RequireAdminAsync`): `users` (list, `PATCH` type, plan, credit), `usage` (cost journal and totals) |
| `/mcp` | `RagMcpTools` | stateless HTTP MCP; tools listed below |

MCP tools: `list_documents`, `list_repositories`, `outline_document`, `grep_passages`, `read_passages`,
`search_knowledge_base`, `search_exhaustive`, `ask_rag`, `list_wikis`, `wiki_index`, `wiki_search`,
`wiki_read_page`, `wiki_graph`, `wiki_trace`. MCP answers are kept short for agents: `list_wikis` returns
`WikiOverviewDto` (freshness, no guidelines or run stats) and `wiki_read_page` returns `McpWikiPage` (capped
links and sources, with totals), not the DTOs of the web API. Their `[Description]` texts are the contract an external
agent reads: keep them precise, keep the step numbering of the default workflow consistent with
`RagMcpExtensions.ServerInstructions` and `RagAgentFactory.Instructions`.

`AgentRag.McpBridge` is a stdio proxy that forwards to `/mcp` with `AGENTRAG_MCP_TOKEN`; it never opens the
database. Tool changes in the API reach it automatically.

## Adding or changing an endpoint

1. Put the rule in a service; keep the action short (validate input → call service → return DTO).
2. Inherit from `UserControllerBase` for the signed-in `UserId`, and load access through
   `LibraryAccess` (`Require(folderId, write: true)` for mutations). Throw `LibraryException(status, msg)`
   for 400/403/404/409; the filter returns `ProblemDetails`. Never return another user's data.
3. Wrap multi-step mutations of the library in `LibraryAccess.BeginMutationAsync` and commit them (serializable on
   PostgreSQL, no-op on the in-memory provider). A move goes through `LibrarySnapshot.RequireMove` and
   `RequirePerimeterChange`, the only place that decides who may change the sharing perimeter.
4. Long operations: `[DisableRequestTimeout]` and `JsonEventStream.WriteAsync` with a heartbeat event;
   honor `CancellationToken`; log scopes and durations, never document text, questions, answers or tokens.
5. Mirror the change in `web/src/api/` and its types (see `agentrag-web`), and in MCP if exposed there.
6. Add tests (see `agentrag-tests`): controller behavior via `TestServer`, access rules, SQL translation.

## Languages (en, fr, es)

`Localization/AgentRagLocalization.cs` picks the interface language per request: `?lang=` (then remembered in the
`agentrag.locale` cookie), the `agentrag.locale` cookie the web app sets, `Accept-Language`, else English. Only
the UI culture changes; number and date parsing keep the host culture.

- Razor pages: `@T["Key"]` (`IHtmlLocalizer<Pages>`, injected in `_ViewImports`) with the texts in
  `Localization/Pages{,.fr,.es}.resx`. Values may hold HTML; `{0}` arguments are encoded. `<html lang>` uses
  `AgentRagLocalization.CurrentLanguage`.
- API messages: keep throwing English (`LibraryException`, `RepositoryHostException`, `InvalidDataException`);
  the HTTP boundary translates with `ServerMessages.Localize` (the filter, NDJSON error events, view errors).
  The English text is the key in `Localization/Messages{,.fr,.es}.resx`: add every new message to all three,
  identical to the code. MCP answers stay English. Clients that must react to an error use a stable `code`
  (`LibraryException.SourcesChanged`), never the message.
- `LocalizationTests` checks key and placeholder parity of the resources and the culture selection order.

## Data model essentials

`KnowledgeFolder` (tree, `OwnerId`, `ParentId`) · `FolderMember` (`read`/`write`, inherited by descendants) ·
`KnowledgeDocument` (`Indexed`, `RepositoryId`, `SourcePath`, `SourceSha`, `PassageOverlap`) ·
`DocumentText` (full text, separate table) · `DocumentChunk` (`Index`, `Content`, `StartLine`,
`Embedding halfvec(512)`) · `RepositoryConnection` (token encrypted with Data Protection, never returned) ·
wiki tables (`Wiki`, `WikiPage`, `WikiLink`, `WikiPageSource`, `WikiSource`, `WikiRun`).

Migrations: `dotnet ef migrations add <Name> --project src/AgentRag.Api`. Name them by intent
(`AddWiki`, `AddPassageSearchIndexes`). The API applies them when it starts, in every environment, and does not start
if one fails: keep them safe on existing data and short. IIS stops an application that takes more than about two minutes
to start, so apply a long one by hand before the merge (`dotnet ef database update --connection …`). `MigrationTests`
fails when the model changed without a migration; CI applies them all to an empty PostgreSQL.

## Configuration

`ConnectionStrings:DefaultConnection`, `OpenAI:{Endpoint,ApiKey,ChatModel,EmbeddingModel,NetworkTimeoutSeconds}`,
`Ingestion:{BatchSize,MaxRetries,SaveCommandTimeoutSeconds}`, `Ocr:{Endpoint,ApiKey,Model,PagesPerRequest,RejectBelow,DoubtfulBelow}`, `Wiki:*`, `OAuth:*`, `Cors:Origins`,
`Usage:{BudgetWindowDays,AdminEmails,Plans,Pricing,Benchmarks}` (every configured model needs a price, validated at startup).
Secrets come from user-secrets or environment variables (`OpenAI__ApiKey`), never from tracked files.

Passwordless sign-in: `EmailSignInService` (`Auth/`) stores the SHA-256 of a single-use token
(`EmailSignInToken`, 15 minutes, at most 5 links per address and hour), creates the account on the first link
with `EmailConfirmed = true` and no password, and the session cookie lasts 30 days (sliding). Mail goes through
`IMailSender` (`Email/SmtpMailSender`, MailKit) with `BrandedEmailTemplate` (Terrier embedded as `cid:terrier`,
exported to `Email/Assets/terrier.png` by `scripts/export_brand.py`). The `Smtp` section holds the server; its
password comes from `dotnet user-secrets set "Smtp:Password" ...` or `Smtp__Password`. Tests register a
`RecordingMailSender` before `AddAgentRagEmailSignIn`.

## Usage quotas and AI costs

- The shared `IChatClient` and `IEmbeddingGenerator` are wrapped in `AddModelClients` by `MeteredChatClient` and
  `MeteredEmbeddingGenerator`: every call writes an `AiUsageEntry` (user, feature, model, tokens, cost from
  `Usage:Pricing`) through `AiUsageRecorder`. Never call a model through another client, or its cost escapes the journal.
- The provider can refuse inside a stream it answered 200 to. `ModelFailureChatClient` turns that into a
  `ModelResponseException`; test for saturation with `ModelFailures.IsRateLimit`. Background work that can wait wraps the
  client in `PatientChatClient`.
- Who pays is ambient: `AiUsageScope.Begin(new(userId, feature, wikiRunId, Enforce))`. A middleware opens a `search`
  scope for signed-in requests; `ChatController` and MCP `ask_rag` open `ask` (enforced), `WikiRunWorker` opens `wiki`
  for `RequestedById` (enforced), ingestion and repository sync open `indexing`, `DocumentOcrWorker` opens `ocr` (enforced, priced per page). Enforced scopes are refused with
  `LibraryException(402, …, "ai_budget_exhausted")` before each chat call once the budget is spent.
- Rules live in `QuotaService`: budget over the rolling window (`ask`, `wiki`, `ocr` and `benchmark` only), `MaxWikis` counted by
  `Wiki.CreatedById`, `WikiRefreshesPerWeek` per wiki after its first completed build. `test` and `admin` accounts
  (and `Usage:AdminEmails`) are unlimited. Catch-all `catch` blocks of model work must let
  `LibraryException.IsAiBudgetExhausted(ex)` through.
- Benchmarks open `benchmark` (enforced) with their `BenchmarkRunId`, and have limits of their own that hold for every
  account (`Usage:Benchmarks`, `QuotaService.BenchmarkAllowanceAsync`). An `AiUsageTally` in the scope adds up its calls.
- Client codes: `ai_budget_exhausted` (402), `wiki_limit_reached` (403), `wiki_refresh_limit` (429 with
  `retryAfterUtc`), `benchmark_limit_reached` (429). Tests: `UsageQuotaTests`, `UsageEndpointsTests`.
