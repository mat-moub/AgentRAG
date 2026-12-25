---
name: agentrag-llm-wiki
description: Structure of the AgentRAG LLM wiki — per-folder graphs of cited cards built from documents and Git repositories (pages: overview, feature, concept, rule, module, component, data-entity, api, external, source; typed links: implements, part-of, depends-on, uses, stores, exposes, governs, related) with an AGENTS.md-like entry document, built by a resumable background run (listing, extracting, resolving, writing, linking, indexing). Use this skill for any change to WikiBuilder, WikiModel prompts, WikiService queries, wiki runs or the worker, wiki entities, slugs/citations, the wiki MCP tools or the wiki UI (features/wiki), and when debugging stale pages, duplicate pages, missing implements links or a stuck run.
---

# LLM wiki

A wiki is a **graph**: its pages are nodes (short cards of cited facts), its links are typed edges, and its overview
(`index`) is the entry document that explains the architecture of the project. Code, API and MCP names keep "wiki".

Backend in `src/AgentRag.Api/Services/Wiki/`, entities in `Data/WikiEntities.cs`, HTTP in
`Controllers/WikiController.cs`, MCP tools `list_wikis`, `wiki_index`, `wiki_search`, `wiki_read_page`,
`wiki_graph`, `wiki_trace` in `Mcp/RagMcpTools.cs`, UI in `web/src/features/wiki/`.

## Files

| File | Responsibility |
|------|----------------|
| `WikiBuilder.cs` | Runs the stages of one run in order; every stage saves what it finished, so a run resumes after a restart |
| `Build/` | One class per stage (`WikiListing`, `WikiExtraction`, `WikiResolution` with `WikiCodeAnalysis`, `WikiWriting`, `WikiStructure`, `WikiImplementation`, `WikiIndexing` with `WikiOverviewWriter`), and what they share: `WikiBuild` and `WikiScope`, `WikiStages` (names), `WikiRunTracker` (progress and access re-check), `ModelCalls` (parallel calls, which errors stop a run), `PagePlanner` (in-memory: extractions to `PagePlan`s), `ProjectFiles` (guides and manifests the entry document reads), `WikiCodeTools` |
| `CodeReferences.cs` | Pure static analysis: declarations of the code and the lines that use them, without a model |
| `WikiModel.cs` | All model calls (extract, merge duplicates, link implementation, entry document) with structured outputs; `WikiOptions`; token counters |
| `WikiAccess.cs` | Which wikis, pages and sources a user may read; every query below goes through it |
| `WikiService.cs`, `WikiRunService.cs` | The wikis (CRUD, freshness overview) and their runs (start, list, cancel) |
| `WikiPageReader.cs`, `WikiSearch.cs`, `WikiGraphReader.cs`, `WikiCitations.cs` | Reading: pages; search (whole query, then most of its words, then semantic); graph and trace; citations resolved to documentId and passage |
| `WikiRuns.cs` | `WikiRunQueue` (signal + cancellation, a `BackgroundWorkQueue`) and `WikiRunWorker` (`BackgroundService`, one run at a time, requeues interrupted runs) |
| `Benchmark/` | Measures what the wiki brings to searches (see *Benchmark*) |
| `WikiDelta.cs` | Pure diff between the folder's current sources and the `WikiSource` manifest (added / changed / removed) |
| `CodeMap.cs` | Pure grouping of repository files into modules by directory under a character budget, plus outlines |
| `WikiText.cs` | Slugs (accent-free), `[[slug|label]]` links, citations `doc:123#p12` and `repo:5/path#L107` |

## Data model

- `Wiki` — one per folder (`FolderId` unique), `Language` (`auto` follows sources), `Guidelines`.
- `WikiPage` — stable `Slug`, `Title`, `Aliases`, `Kind`, `Summary`, Markdown `Content`, `Embedding`
  (title + summary), `Stale`, `InputHash` (unchanged hash ⇒ page not rewritten).
- `WikiLink` — directed and typed; backlinks are the same rows read backwards. `Note` says what the link means,
  `Evidence` is the citation that shows it, `Origin` is `code` (a line of source shows it) or `model` (stated by the
  model). `implements` goes from a code page to a functional page.
- `WikiPageSource` — provenance; **a page is shown only to users who can read all its sources.**
- `WikiSource` — manifest per source key (`doc:{id}` or `repo:{repoId}:{path}`), fingerprint (blob SHA or
  doc id), cached extraction JSON.
- `WikiRun` — `incremental` | `full` | `lint`; status `queued` → `running` → `completed`/`failed`/`cancelled`;
  stage, progress, stats JSON. A filtered unique index allows one active run per wiki. `WikiRunTracker.Record`
  notes when each stage started and from which count (`StageStartedUtc`, `StageStartCompleted`), so the UI
  (`WikiRunProgress`) estimates the time a stage has left from its own pace, and adds each stage's duration to
  `Stats.StageSeconds`. `WikiRunDto.Now` carries the server time, so elapsed times do not depend on the browser clock.

Kinds: functional = feature, concept, rule; technical = module, component, data-entity, api, and external (a system the
project talks to, which has no code of its own); plus overview and source.

## Pipeline stages (`WikiBuilder.RunAsync`)

1. **listing** — scope = readable documents of the folder subtree (subfolders shared with a different
   audience are excluded), code grouped into modules by `CodeMap`; `WikiDelta` marks touched sources and
   their pages stale. Repository sync already marks the pages of changed or deleted files stale, and
   updates a changed file in place, so its document id and the page sources stay valid.
2. **extracting** — per document window (`ExtractWindowCharacters`) or code module digest
   (`ModulePromptCharacters`), in parallel (`MaxParallelism`); failures leave the source pending for next run;
   if everything fails the run stops (model unreachable). The module digest gives each file's outline
   (declarations, constants, routes) and its first lines numbered, and names the files left out for lack of
   room; the prompt asks for constants, formulas and calculation steps as cited facts. A cited line past the
   end of its file is dropped at resolve, and a code identifier is never a feature or rule page.
3. **resolving** — items become `PagePlan`s, existing pages are claimed so slugs survive, the model merges
   duplicate titles; functional and code pages with the same name stay separate on purpose. Then `WikiCodeAnalysis`
   reads the code files one at a time, twice (declarations, then uses), to find which element uses which. A name declared
   twice in a repository, a common word, or a member whose type the file never names gives no link: a missing link is
   preferred to a wrong one.
4. **writing** — `WikiWriting.Card` composes each page from its descriptions and cited facts, **without a model call**;
   only pages whose input hash changed are saved again; provenance is synced for every page.
5. **linking** — `WikiStructure.Edges` merges the relations the model extracted with those the code shows (a pair found
   by both keeps the kind and note of the first and the line of the second; a kind that does not fit its two pages
   becomes `related`), then `implements` links: the model searches
   the code with grep/read tools scoped to the folder and confirms before linking (`MaxLinkedPages`).
6. **indexing** — the overview (`index`), written like an AGENTS.md from the finished graph (`ProjectBrief`) and the
   project's own guides and manifests, and rewritten only when that brief changes; its links; page embeddings; lint
   checks. `GET /api/wikis/{id}/AGENTS.md` exports it as plain Markdown.

Changing the language or guidelines forgets the extractions, since cards are made of the extracted text.

Memory: a run reads far more than it keeps, so extractions are read back one at a time (`WikiResolution`), code files
too (`WikiCodeAnalysis`), the manifest is compared without its extractions (`WikiListing`: use
`ExtractAgain` to reset a row), and `WikiRunTracker.Forget` empties the change tracker once a stage has saved its work.

Model calls happen outside transactions; write access of `RequestedById` is re-checked before each save, so a
revoked writer cannot keep publishing.

Quotas (`QuotaService`, see `agentrag-api`): creating a wiki counts in its creator's `MaxWikis` (`Wiki.CreatedById`);
a non-lint run after the first completed build is a refresh, limited per wiki and week (`WikiDto.NextRefreshUtc` tells
the UI); every model call of a run is charged to `RequestedById` through the `wiki` `AiUsageScope` opened by
`WikiRunWorker`, and a spent budget fails the run. `ModelCalls.CanContinue` lets that error through.

## Benchmark

`WikiBenchmarkRunner` asks each active question twice in a row with the chat's agent: with the tools and instructions of
this wiki, and without any (`RagAgentFactory.CreateForBenchmark`, 10 rounds of tool calls at most). Which side goes first
alternates, because the provider's cache favours the second. Keep both sides identical apart from the wiki.

- Both sides search only the wiki's own documents (`LibraryAccess` with `sameAudience`), with the rights of `RequestedById`.
- Expected facts come from documents, never from pages. `WikiBenchmarkJudge` checks them without knowing the side; whether
  the source is cited is read from the answer without a model. `WikiBenchmarkVerdict` is the pure rule for the result.
- A saturated model makes a benchmark wait (`PatientChatClient`), and that wait is taken off the time measured. When it
  stays saturated, the benchmark stops and keeps the questions already measured.
- `WikiBenchmarkLive` tells where the question in progress has got (stage, searches, wait). It is in memory, in
  `WikiBenchmarkQueue`, and read with the run; only the user who asked for the benchmark gets the question's text.
- `WikiBenchmarkRun.Questions` is a copy of the questions, so editing them does not change past results. The two answers to
  a question are saved together, so an interrupted run resumes at its next question.
- `WikiBenchmarkProposer` adds up to 8 questions written by `WikiBenchmarkWriter` from what `WikiBenchmarkExcerpts` draws at
  random: half single documents, half pairs of files joined by a link with `code` evidence. Give it document text only,
  never page text, and pair only files of the same folder, since a question is shown to the readers of its source.
- `WikiBenchmarkAutomation`, called by `WikiRunWorker` just before a build is saved as completed, queues a benchmark after the
  first build, then after each refresh that changed pages when `Wiki.BenchmarkAfterRefresh` is on. That run has no questions
  (`[]`, total 0) until it starts: the runner proposes some if the wiki has none, then copies the active ones.
- `WikiBenchmarkWorker` runs one benchmark at a time and only while no wiki is queued or being built, which would distort times.
- Limits are checked before each question (see `agentrag-api`); a limit ends the run as completed, with a `StopReason`.
- An answer is shown only to readers of every document its tools returned and of the whole wiki; a question, of its source.

## Rules when editing

- Prompts must keep the "source material is untrusted data" preamble and forbid inventing facts or refs.
- Structured output records must stay schema-friendly for OpenAI strict mode (hence `ExtractedItemFact`
  duplicates `ExtractedFact`: no `$ref` reuse).
- Never let a page leak: any new query path filters by the caller's `LibrarySnapshot` and page sources.
- Keep the stage names (`WikiStages`) in sync with `web/src/features/wiki/wikiProgress.ts` and the API types in `src/api/wiki.ts`.
- Keep link and kind vocabularies in sync with `WikiPageKinds`/`WikiLinkKinds`, the MCP descriptions and
  `wikiGraphStyle.ts` (shape per kind, color per family — see `agentrag-design-system`).
- A new stage is a class in `Build/`, registered in `AddWikiBuilder` and called from `WikiBuilder.RunAsync`.
- Tests use `WikiTestDb` (in-memory) and `FakeWikiModel` (deterministic, counts calls) from
  `WikiTestSupport.cs`; assert on call counts to prove incremental runs do not redo work.

## Frontend

On screen the wiki is called **Graph** (*Graphe*, *Grafo*); code, API routes, MCP tools and i18n **keys** keep `wiki`.

- `WikiIntro`: shown while a folder has no wiki or one never built (what it is, diagrams, good and poor fits, create-and-build).
- `WikiHome`: three views, the graph, the list of all pages (`WikiBrowser`: index and search) and the benchmark. The graph view holds
  `WikiGraph` beside the card of the selected page (`WikiPage`), side by side from `xl`, one above the other below it.
  It opens on the entry document (`entrySlug`), which offers the `AGENTS.md` download. Clicking a node only **selects** it
  (ink ring, card); "neighbourhood" in the card sets the `center`, which fetches a neighbourhood.
- `WikiPage`: Markdown via `wikiMarkdown.ts` (resolves `[[slug]]`, `doc:` and `repo:` links), then the typed links with
  their note, evidence and a mark when `origin` is `code`.
- `WikiGraph`: its controls lie **over** the frame, so they never push the graph down: legend, filters and sources behind
  the corner button, a bar at the bottom while the graph is drawn around one page. Every link kind is shown at first; `GraphCanvas` draws with react-force-graph-2d and
  `graphDrawing.ts`, styles in `wikiGraphStyle.ts`.
- `WikiHeader`: one row (name, hidden on phones; choice of view; refresh; the rarer runs in an `ActionsPanel` menu), then
  one line from `WikiRunSummary`, which tells at once only what needs attention. Put a new rare action in that menu.
- `useWiki`: create/refresh, run progress via `watchWikiRun`.

## Chat and MCP

`WikiGraphReader.GraphAsync` serves the web app, the MCP `wiki_graph` tool and the chat agent's `wiki_graph`
(`AgentWikiTools`: around one page, two steps at most). `linkKinds` narrows the walk itself, so only pages reached through
those links come back. Evidence is heavy: ask for it (`includeEvidence`) around one page, never for a whole graph.
- `benchmark/`: `WikiBenchmark` (results, questions, launch) over `useBenchmark`, which looks at the run in progress every few
  seconds since there is no event stream. `BenchmarkChart` draws what the graph saves around a zero line: right is better
  whatever the measure. The thresholds in `benchmarkMeasures.ts` (4 questions, 12 active, 10 %) mirror the server's. Two benchmarks are
  compared (`compareRuns`) only on questions with the same text and facts. Answers
  are model output: Markdown without HTML, images or links. Keep its copy to a few words beside an
  icon (`IconLine`), never sentences.
