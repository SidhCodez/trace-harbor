# System Architecture: Trace Harbor

| | |
|---|---|
| **Version** | 0.1 (draft, planning stage) |
| **Date** | December 19, 2026 |
| **Owner** | Siddiq (solo developer, final-year project) |
| **Inputs** | `PRD.md`, `TRD.md`, `TECH_STACK.md`, `BYOK_SPEC.md` |
| **Goal** | A production-feasible design that one developer plus coding agents can build quickly, with a $0 budget |

> **Adaptation notes (read first).**
> 1. Trace Harbor is an **analysis pipeline with a dashboard**, not a chat application. The main AI flow is a background job that produces stored results. "Streaming" therefore means **streaming job progress** (and optionally streamed text for the onboarding guide), not a chat transcript.
> 2. **A vector store is not required for the MVP.** Retrieval for claims is *deterministic* (evidence is looked up by file path, commit and issue links, not by similarity). This is more accurate and cheaper. A vector index is designed here as an **optional post-MVP feature** ("Ask about this repository" Q&A), so the design is ready if you add it. See sections 4.2 and 5.2.
> 3. Everything stays inside the free tiers listed in `TECH_STACK.md`. Items marked *(verify)* need a check before use.

---

## 1. Recommended Technology Stack

Full details and licenses are in `TECH_STACK.md`. Summary:

| Concern | Choice | Notes |
|---|---|---|
| Frontend framework | **Next.js (React, TypeScript, App Router)** | Tailwind, shadcn/ui, React Flow, TanStack Query |
| Backend runtime | **Node.js (Active LTS) + Fastify + TypeScript** | One codebase with two entrypoints: `api` and `worker` |
| Validation | **Zod** | Requests, model outputs, shared types |
| AI SDKs | **None required.** A small in-house **Shared Model Service** with provider adapters over `fetch` | Keeps dependencies small and avoids lock-in. Optional: the open-source Vercel AI SDK for the stretch chat UI only *(decide in an ADR)* |
| Model access | User's own key (Gemini, Groq, OpenRouter, OpenAI-compatible) or local Ollama | BYOK; project pays $0 |
| Relational database | **PostgreSQL on Neon Free** | Also holds the queue, cache tables and (optionally) vectors |
| Vector store | **None in the MVP.** Optional: **pgvector inside the same Postgres** *(verify extension availability on your Neon plan)* | No separate vector database service |
| Queue | **pg-boss** (Postgres-backed) | No Redis |
| Session and cache layer | Signed cookies for sessions; **Postgres cache tables + in-process LRU** for cached data; TanStack Query on the client | No Redis, no cost |
| Hosting | **Vercel** (frontend), **Render free web service** (API + worker), **Neon** (database) | Fallbacks: GitHub Actions runner, local Docker |
| CDN | Vercel's built-in edge network for the frontend | Free; API traffic goes directly to Render |
| CI/CD | GitHub Actions | Free for public repositories *(verify)* |

---

## 2. Frontend Architecture

### 2.1 Application structure (Next.js App Router)

```
/                       Landing / sign in
/repos                  Repository list + add repository
/repos/[repoId]         Repository overview (job status, summary)
/repos/[repoId]/architecture   Module graph + onboarding guide
/repos/[repoId]/hotspots       Hotspot list
/repos/[repoId]/cases/[caseId] Case file with receipts
/repos/[repoId]/files/[...path] File View (structure + history)
/jobs/[jobId]           Live job progress, pause/resume controls
/settings/providers     Model provider keys (BYOK)
/settings/data          Delete analyses, delete keys
/admin                  Usage and storage meter (owner only)
```

### 2.2 Component hierarchy

```
<RootLayout>                         (global error boundary: app/error.tsx)
 ├─ <Providers>                      QueryClientProvider, Theme, Toaster
 ├─ <AppShell>
 │   ├─ <TopNav>                     user menu, provider status badge
 │   ├─ <SideNav>                    repo list, quick links
 │   └─ <main>
 │       └─ <RouteSegmentBoundary>   (route-level error.tsx + loading.tsx)
 │            └─ Page
 │
 ├─ Page: ReposPage
 │   ├─ <AddRepoForm>                URL input, estimate dialog
 │   └─ <RepoList> → <RepoCard> → <JobStatusBadge>
 │
 ├─ Page: ArchitecturePage
 │   ├─ <PanelBoundary>              (component-level boundary)
 │   │   └─ <ModuleGraph>            React Flow, lazy loaded, node cap
 │   ├─ <OnboardingGuide>            Markdown renderer
 │   └─ <GraphLegend> <ModuleSidePanel>
 │
 ├─ Page: HotspotsPage → <HotspotTable> → <HotspotRow>
 ├─ Page: CasePage → <CaseHeader> <ReceiptList> → <ReceiptItem> → <EvidenceLink>
 ├─ Page: FileViewPage
 │   ├─ <StructurePane>              dependencies, dependents, module
 │   └─ <HistoryPane>                receipts, raw evidence, "not yet explained" state
 │
 ├─ Page: JobPage
 │   ├─ <JobProgress>                steps list, uses useJobStream
 │   ├─ <JobControls>                Resume, Switch credential, Cancel
 │   └─ <UsageSummary>               calls and tokens so far
 │
 └─ Page: ProvidersPage
     ├─ <CredentialList> → <CredentialRow>
     ├─ <AddCredentialForm>          password field, cleared after submit
     └─ <PrivacyNotice>
```

### 2.3 State management

| Kind of state | Tool | Examples |
|---|---|---|
| **Server state** (data from the API) | **TanStack Query** | repositories, analyses, case files, file records, credentials (summary only) |
| **Live job state** | `useJobStream` hook (SSE with polling fallback) writing into the Query cache | step progress, pause status |
| **URL state** | Next.js router and search params | selected file path, selected module, active tab |
| **Local UI state** | `useState` and `useReducer` | dialogs, form fields, graph selection |
| **Cross-component UI state** (small) | **Zustand** (MIT) or React context | graph filter settings, theme |
| **Secrets** | **Never in client state** after submit | keys are sent once and cleared |

Rule: no global store for server data; the query cache is the single source.

### 2.4 Streaming hooks

**`useJobStream(jobId)`** (MVP, required):
- Opens `EventSource` to `GET /api/jobs/:id/events`.
- Server sends events: `step_started`, `step_progress`, `step_completed`, `usage_update`, `paused`, `failed`, `completed`, plus a `heartbeat` every 15 seconds.
- Each event carries an incrementing **event id**. On disconnect the browser reconnects automatically with `Last-Event-ID`, and the server replays missed events from the `job_events` table.
- **Polling fallback:** while a job is active, the hook also requests `GET /api/jobs/:id` every 30 seconds. This keeps state correct if SSE is blocked and counts as traffic that helps keep the free host awake.
- On `completed` or `failed` it stops, invalidates related queries, and shows the result.

**`useGuideStream(analysisId)`** (optional): for providers that support token streaming, the worker writes guide text as chunks into a `guide_chunks` table and emits `guide_delta` events, so the browser can show the onboarding guide as it is written. If not supported, the guide appears when complete.

**`useChatStream(repoId)`** (stretch, only if the "Ask about this repository" feature is built): `POST /api/repos/:id/ask` returns an SSE stream of `token`, `citation`, and `done` events. Inputs and citations are validated; the hook handles abort (user presses Stop) and retry.

### 2.5 Error boundary layout

| Level | Mechanism | Behaviour |
|---|---|---|
| **App** | `app/error.tsx` and `app/global-error.tsx` | Friendly crash page, "Reload" button, error id; no stack traces for users |
| **Route** | `error.tsx` per route segment | Page-level message and retry; navigation stays usable |
| **Panel** | `<PanelBoundary>` (React error boundary) around the graph, guide, receipts | A failing graph cannot break the rest of the page; shows "This panel failed to load" with retry |
| **Data** | Query `onError` mapped to normalized API error codes | Toast or inline message with actionable text (for example "Your provider's daily limit was reached") |
| **Stream** | `useJobStream` exposes `status: connecting / live / degraded / failed` | "Degraded" means polling mode; UI stays truthful |
| **Loading** | `loading.tsx` and skeleton components | Includes a "waking up the server" state for cold starts |

All user-facing errors are produced from **error codes**, not raw server messages, so nothing sensitive leaks.

---

## 3. Backend Architecture

### 3.1 Process model
One Docker image, two entrypoints:

- `api`: Fastify HTTP server (routes, auth, SSE).
- `worker`: pg-boss worker that runs analysis jobs.

On the free Render service they run **in the same process** (single free service). The code keeps them separate so they can be split later or moved to another host without changes.

### 3.2 API routes

All routes are under `/api`, JSON, authenticated unless stated. Exact schemas go in `API_SPEC.md`.

| Group | Routes |
|---|---|
| Health (public) | `GET /health` (no database call) |
| Auth | `GET /auth/github`, `GET /auth/github/callback`, `POST /auth/logout`, `GET /me` |
| Providers | `GET /providers`, plus the credential routes in `BYOK_SPEC.md` (`POST/GET/PATCH/DELETE /credentials`, `POST /credentials/:id/test`) |
| Repositories | `POST /repos` (validate URL, estimate), `GET /repos`, `GET /repos/:id`, `DELETE /repos/:id` |
| Jobs | `POST /jobs/estimate`, `POST /jobs`, `GET /jobs/:id`, `GET /jobs/:id/events` (SSE), `POST /jobs/:id/resume`, `POST /jobs/:id/cancel` |
| Results | `GET /repos/:id/architecture`, `GET /repos/:id/hotspots`, `GET /repos/:id/cases/:caseId`, `GET /repos/:id/files?path=...` (File View record) |
| Usage | `GET /usage/jobs/:id`, `GET /admin/storage` (owner only) |
| Stretch | `POST /repos/:id/ask` (SSE) |

### 3.3 Layers and controller boundaries

```
HTTP route (Fastify)          parse + validate input (Zod), auth check, call one controller
   │
Controller                    translate HTTP <-> domain; no business logic, no SQL
   │
Service (domain)              business rules, orchestration, authorization by owner id
   │            │
Repository      Module adapters / Model Service / GitHub client
(Drizzle SQL)   (external or heavy work, behind interfaces)
```

Rules:
- Controllers never talk to the database or providers directly.
- Services never import Fastify types.
- Only the **Model Service** may call model providers.
- Only the **Credential Service** may decrypt keys, and only inside the worker.
- Every repository function takes `userId` and filters by it (no cross-user reads).

### 3.4 Services and responsibilities

| Service | Responsibility |
|---|---|
| `AuthService` | OAuth exchange, session creation |
| `CredentialService` | encrypt, store, validate, decrypt (worker only), delete |
| `RepoService` | URL validation, size check, repository records |
| `JobService` | create jobs, estimate, state machine, resume, cancel, events |
| `IngestService` | sandboxed clone, file filtering, history extraction |
| `ArchitectureModule` (adapter) | wraps Understand-Anything, returns the shared facts format |
| `EvidenceModule` (adapter) | wraps ColdCase pieces: hotspots, evidence collection, claim drafting, verification |
| `ModelService` | provider adapters, retries, token accounting, normalized errors |
| `PromptService` | load versioned prompts, budget and compile prompts, redact secrets |
| `VerifierService` | deterministic claim verification |
| `ResultService` | builds File View joins and API result shapes |
| `GitHubClient` | OAuth user data, REST calls with ETag cache |

### 3.5 LLM orchestration pipeline (inside the worker)

One job runs a fixed pipeline. Each step is **idempotent** and writes a checkpoint.

```
Job start
  1. VALIDATE      credential present, estimate within caps
  2. CLONE         sandboxed temp dir, depth and size limits
  3. FILTER        ignore lists, binary and secret files excluded
  4. FACTS         static analysis: file tree, imports, entry points, modules   (no model)
  5. HISTORY       git log, blame, hotspot scoring, evidence collection, evidence ids  (no model)
  6. MODULE TEXT   for each module: compile prompt -> model -> validate -> store
  7. GUIDE         compile onboarding prompt from facts -> model -> validate -> store
  8. CLAIMS        for each hotspot: compile prompt with ranked evidence -> model
                     -> schema validate -> id check -> VERIFY (deterministic) -> store receipts
  9. ERAS          history summaries (optional, capped)
 10. FINALIZE      build file records (join of structure and history), delete clone, mark completed
```

Per-step common wrapper (the "orchestrator"):

```
runStep(step):
  if step.done: skip                       // resume support
  context  = Retriever.build(step)         // deterministic evidence selection
  prompt   = PromptService.compile(step, context, budget)   // template + redaction + token budget
  response = ModelService.generate(prompt, credential)      // retries, backoff, timeouts, usage
  parsed   = Zod.validate(response)        // BAD_OUTPUT -> retry once -> fail step
  checked  = Verifier.check(parsed)        // claims only; drop unsupported
  Store.save(checked, promptVersion, model, usage)
  Events.emit(step_completed, usage)
```

Failure of one step does not abort the job unless it is critical (clone, facts). A failed claim step marks that hotspot "not explained" and continues.

### 3.6 Job state machine

```
queued -> running -> completed
            |  |
            |  +-> paused_rate_limited -> running (resume)
            +----> failed
any non-final -> cancelled
```

States and events are stored in `jobs` and `job_events`. A heartbeat timestamp lets startup recovery find jobs orphaned by a restart.

---

## 4. AI Inference Flow (End to End)

### 4.1 Main flow: a claim-drafting step (MVP)

Trace from user action to stored, displayed result:

1. **User action:** the user clicks "Analyze" on a repository with a chosen credential. The browser calls `POST /api/jobs` with `repoId`, `credentialId`, and an `Idempotency-Key` header.
2. **API:** validates input (Zod), checks ownership, caps and rate limits, inserts a `jobs` row, enqueues with pg-boss, returns `202 { jobId }` in under 2 seconds.
3. **Browser:** navigates to the job page; `useJobStream` opens the SSE connection.
4. **Worker:** pg-boss hands the job to the worker, which loads the credential, decrypts the key **in memory**, and runs steps 1 to 5 (no model calls).
5. **Retrieval (deterministic, for each hotspot):**
   - Look up the hotspot's evidence items in Postgres by file path and linked commit, PR and issue ids.
   - Rank them (touches the file, mentions it, fix keywords, recency).
   - Trim to the input token budget.
6. **Prompt compilation:** `PromptService` loads `claim_draft/vN`, builds: shared system block + task instructions + evidence block with delimiters and ids + output reminder. It **redacts secrets**, replaces author emails with labels, counts tokens, and reserves output space.
7. **Model inference:** `ModelService` sends the request through the adapter for the user's provider with a 60-second timeout. It returns text plus usage.
8. **Validation:** parse JSON, validate with Zod, check that every cited evidence id was in the prompt. One retry on failure.
9. **Verification:** `VerifierService` checks each claim against the real evidence (cited items exist, touch the file, key facts appear). Failures are discarded and counted.
10. **Persist:** save receipts, case file, usage (`ai_calls` row: provider, model, prompt version, tokens, latency) and emit `step_completed`.
11. **Stream to browser:** the event goes out over SSE; the UI updates the progress list and, when done, links to the case file.
12. **Read path (later, no model):** opening a case file or File View reads stored rows only.

### 4.2 Optional flow: "Ask about this repository" with vector retrieval (stretch)

Build only if time remains after the MVP is stable.

1. **Index time (once per analysis, after finalize):** chunk files by function or class and evidence text by item; request embeddings from the user's provider *(embedding availability varies by provider; Ollama and Gemini offer embedding models, verify)*; store vectors in a `chunk_embeddings` table with `embedding_model` and `dimension`.
2. **Query time:**
   - Browser: `POST /api/repos/:id/ask` with the question.
   - API: validates, rate-limits, enqueues nothing (short interactive call) and opens an SSE stream.
   - **Retrieval:** embed the question with the **same embedding model** used for indexing; run a nearest-neighbour query (cosine distance, HNSW index) filtered by `repo_id` and `embedding_model`; also fetch the file record and evidence for any file path mentioned (hybrid with deterministic lookup).
   - **Prompt compilation:** shared system block + question + top-k chunks with ids + citation instructions, trimmed to the token budget.
   - **Inference:** streamed provider call; tokens are forwarded as `token` events.
   - **Post-check:** citations must reference chunk ids that were in the prompt; unsupported citations are stripped before the final `done` event.
   - **Persist:** log usage only (no question text stored by default).
3. Because users bring different providers, **vectors from different embedding models cannot be mixed**. A user who changes the embedding model must re-index.

### 4.3 Request lifecycle diagram (main flow)

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant A as API (Fastify)
    participant D as PostgreSQL (Neon)
    participant W as Worker (pg-boss)
    participant G as GitHub
    participant M as Model Service
    participant P as User's Model Provider

    B->>A: POST /api/jobs (repoId, credentialId, Idempotency-Key)
    A->>D: insert job, enqueue
    A-->>B: 202 jobId
    B->>A: GET /api/jobs/:id/events (SSE)
    W->>D: claim job, load credential (ciphertext)
    W->>W: decrypt key in memory
    W->>G: git clone (depth and size limits)
    W->>W: static analysis and history extraction (no model)
    W->>D: save facts, hotspots, evidence ids
    loop each module and hotspot step
        W->>W: retrieve evidence, compile prompt, redact, budget
        W->>M: generate(prompt, credential)
        M->>P: HTTPS request
        P-->>M: response and usage
        M-->>W: text, usage or normalized error
        W->>W: validate schema, check ids, verify claims
        W->>D: save results, usage, checkpoint
        W-->>A: event step_completed
        A-->>B: SSE step_completed
    end
    W->>D: build file records, delete clone, mark completed
    A-->>B: SSE completed
    B->>A: GET results (architecture, cases, file view)
    A->>D: read stored rows (no model calls)
    A-->>B: JSON
```

---

## 5. Data Storage Strategy

### 5.1 Relational database: PostgreSQL (Neon Free)

Why Postgres: relational data (users, repos, jobs, evidence links), `jsonb` for graphs, built-in queue through pg-boss, optional vectors through pgvector, free tier with no expiry.

Logical tables (full definitions go in `DATABASE_SCHEMA.md`):

| Group | Tables |
|---|---|
| Identity | `users`, `sessions` (or signed-cookie only) |
| Providers | `provider_credentials`, `job_secrets` |
| Repositories | `repositories`, `analyses` (repo + commit hash + versions) |
| Jobs | `jobs`, `job_steps`, `job_events`, `ai_calls` (usage log) |
| Structure | `files`, `modules`, `file_dependencies`, `entry_points` |
| History | `hotspots`, `evidence_items`, `claims`, `receipts`, `case_files` |
| Join | `file_records` (key: analysis, path) used by File View |
| Cache | `github_cache` (ETags, responses), `result_cache` (keyed hashes) |
| Optional vectors | `chunk_embeddings` |
| Queue | pg-boss's own tables |

Storage limits: Neon Free allows 1 GB per project, and writes fail beyond that *(checked Dec 2026)*. Therefore store facts, verified results and short evidence excerpts, never repository copies, and enforce retention limits per user.

### 5.2 Vector indexing (optional, post-MVP)

| Decision | Choice |
|---|---|
| Store | **pgvector** in the same Postgres *(verify that the extension is available on the Neon Free plan)* |
| Index type | **HNSW** with cosine distance (better recall and no training step; fine at this small scale). IVFFlat is the fallback if memory is tight |
| Granularity | One row per code chunk or evidence item |
| Columns | `repo_id`, `analysis_id`, `chunk_id`, `kind`, `path`, `text_hash`, `embedding_model`, `dimension`, `embedding` |
| Filters | Always filter by `repo_id` and `embedding_model` before similarity ranking |
| Size control | Cap chunks per analysis; skip vectors for repositories over the cap |
| Re-index | Required when the embedding model changes |

If pgvector is not available on the free plan, drop the stretch feature or use a small in-memory index rebuilt from stored chunks. Do **not** add a separate paid vector service.

### 5.3 Session and caching layers

| Layer | Mechanism | What it caches | Lifetime and notes |
|---|---|---|---|
| Browser | TanStack Query cache | API responses | Minutes; stale-while-revalidate |
| HTTP | `Cache-Control` and ETag on result endpoints | Immutable analysis results (keyed by commit hash) | Long for immutable data |
| Server memory | In-process LRU | Hot lookups (for example file records) | Lost on restart or sleep, so never the source of truth |
| Postgres cache tables | `github_cache`, `result_cache` | GitHub responses (ETags), computed joins, token estimates | Survives restarts; TTL columns; cleaned by a scheduled task |
| Session | Signed, HTTP-only, secure cookie with short expiry (server session row only if revocation is needed) | Login state | Hours to days |
| Job secrets | Encrypted rows in `job_secrets` with `expires_at` | Session-only keys | Deleted at job end or expiry |

There is **no Redis**. If you later need a shared fast cache, add it behind an interface; the MVP does not.

### 5.4 Result cache key
`(repo_id, commit_hash, module_version, prompt_id, prompt_version, provider, model)`. Identical inputs reuse stored results and cost zero tokens.

---

## 6. Authentication and Security Approach

### 6.1 User authentication
Required, because users store keys and see their own analyses.

- **GitHub OAuth** (free) with minimal scopes (public data only in the MVP).
- Session: signed, HTTP-only, secure, same-site cookie; short lifetime; logout clears it.
- CSRF protection on all state-changing routes; CORS limited to the frontend origin.
- All data queries filter by `user_id`. Tests cover cross-user access.

### 6.2 API key security (user model keys)
Full rules in `BYOK_SPEC.md`. In short:
- Keys are submitted once, validated, encrypted with **AES-256-GCM** (random IV, AAD bound to user and credential id), and never returned to the browser.
- Decryption happens only inside the worker, in memory, for the duration of a step.
- Never logged; the logger has a redaction list; there is a test that fails if a fake key appears in logs.
- Session-only mode stores a short-lived encrypted job secret that is deleted at the end of the job.
- The key is **never placed inside any prompt**.

### 6.3 Environment variables and secrets

| Variable | Where it lives | Notes |
|---|---|---|
| `CREDENTIAL_ENCRYPTION_KEY` | Render environment settings and local `.env` | Required; app refuses to start without it |
| `DATABASE_URL` | Render settings and local `.env` | Neon connection string |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | Render settings | OAuth app |
| `SESSION_SECRET` | Render settings | Cookie signing |
| `NEXT_PUBLIC_API_URL` | Vercel settings | The only variable that reaches the browser; contains no secret |
| `ALLOW_LOCAL_PROVIDERS`, caps | Render settings | Behaviour flags |

Rules: `.env` is git-ignored; `.env.example` has empty values; no secret appears in the frontend bundle; a CI secret scan (gitleaks) blocks accidental commits.

### 6.4 Other security controls
- **Sandboxed clones** in temporary directories; repository code is never executed.
- **Prompt injection defense:** repository text is untrusted data in delimiters; the model's output never triggers actions or tools; schema validation; claims must cite evidence ids present in the prompt; the deterministic verifier drops unsupported claims.
- **SSRF protection** for repository URLs and custom provider URLs.
- **Rate limits** per user and per IP; caps on jobs per day.
- **Security headers** and strict content types.
- **Dependency hygiene:** lock files, Dependabot, audit in CI.

---

## 7. External Services and APIs

| Service | Purpose | Integration | Free-tier notes |
|---|---|---|---|
| **GitHub OAuth** | Sign-in | OAuth 2.0 web flow | Free |
| **GitHub git and REST API** | Clone, PRs, issues | git CLI, Octokit, ETag caching | Rate-limited; authenticate and cache |
| **Model providers (user's)** | Text generation (and optional embeddings) | Provider adapters | Free tiers or local Ollama; user's quota |
| **Vercel** | Frontend hosting and CDN | Git-connected deploys | Hobby plan; personal and non-commercial *(verify)* |
| **Render** | API and worker hosting | Docker deploy from GitHub | Free web service sleeps after 15 min idle; ephemeral disk *(checked Dec 2026)* |
| **Neon** | PostgreSQL | Connection string | 1 GB, 100 compute-hours per month, scale-to-zero *(checked Dec 2026)* |
| **GitHub Actions** | CI, scheduled backups, optional heavy-job runner | Workflows | Free for public repositories *(verify)* |
| **CDN** | Static assets and edge caching | Vercel's built-in network | Free; optional Cloudflare in front of the API is possible but not needed |
| **Uptime monitor (optional)** | Pre-demo wake-up and health | Free external pinger hitting `/health` | Use sparingly; consumes free hours *(verify service limits)* |
| **Ollama (local)** | Local model fallback | HTTP to a local or self-hosted URL | Free; hardware-limited |

---

## 8. Architectural Data-Flow Diagrams

### 8.1 System context

```mermaid
flowchart LR
    U["User (browser)"]

    subgraph T1["Tier 1: Frontend (Vercel)"]
        FE["Next.js dashboard\nTanStack Query, useJobStream, React Flow"]
    end

    subgraph T2["Tier 2: Backend (Render free service)"]
        API["Fastify API\nroutes, controllers, SSE"]
        WK["Worker (pg-boss)\norchestration pipeline"]
        SVC["Services:\nPrompt, Verifier, Credential,\nIngest, Result"]
        MS["Model Service\nprovider adapters"]
        MOD["Module adapters:\nArchitecture, Evidence"]
    end

    subgraph T3["Tier 3: Database (Neon)"]
        PG[("PostgreSQL\nrelational data, queue, caches,\nencrypted credentials,\noptional pgvector")]
    end

    GH["GitHub\n(OAuth, git, REST)"]
    LLM["User's model provider\nGemini / Groq / OpenRouter /\nOpenAI-compatible / Ollama"]

    U --> FE
    FE -->|"REST + SSE"| API
    API --> SVC
    API --> PG
    API -->|"enqueue"| PG
    WK -->|"claim job"| PG
    WK --> SVC
    WK --> MOD
    MOD --> MS
    SVC --> MS
    MS -->|"HTTPS, user's key"| LLM
    WK -->|"clone, API"| GH
    API -->|"OAuth"| GH
    SVC --> PG
```

### 8.2 Worker pipeline

```mermaid
flowchart TD
    S([Job claimed]) --> V[Validate credential and caps]
    V --> C[Sandboxed clone]
    C --> F[Filter files and secrets]
    F --> X[Static analysis: graph, entry points]
    X --> H[History: hotspots, evidence ids]
    H --> L{For each step}
    L --> R[Retrieve evidence - deterministic]
    R --> PC[Compile prompt: template, redact, budget]
    PC --> MI[Model inference]
    MI --> SV{Schema valid?}
    SV -- no, first time --> PC
    SV -- no, again --> FS[Mark step failed or not explained]
    SV -- yes --> VR[Verify claims - deterministic]
    VR --> ST[Store results, usage, checkpoint]
    FS --> L
    ST --> L
    L -- all steps done --> FIN[Build file records, delete clone]
    FIN --> E([Completed])
    MI -. rate limit or quota .-> PA[Pause job and save progress]
    PA -. resume .-> L
```

### 8.3 Frontend data flow

```mermaid
flowchart LR
    subgraph Browser
        P[Page component] --> Q[TanStack Query cache]
        P --> JS[useJobStream hook]
        JS -->|"SSE events + 30 s polling"| Q
        Q --> UI[Panels: graph, guide, receipts, file view]
        UI --> EB[PanelBoundary]
    end
    Q <-->|"REST JSON"| API[(API)]
    JS <-->|"EventSource"| API
```

---

## 9. Repository Directory Structure

Monorepo (pnpm workspaces). UI, backend, prompts, and utilities are separate packages.

```
trace-harbor/
├─ apps/
│  ├─ web/                          # TIER 1: Next.js frontend
│  │  ├─ app/                       # routes (App Router), error.tsx, loading.tsx
│  │  │  ├─ (auth)/  repos/  jobs/  settings/  admin/
│  │  ├─ components/
│  │  │  ├─ graph/                  # ModuleGraph, GraphLegend
│  │  │  ├─ case/                   # ReceiptList, EvidenceLink
│  │  │  ├─ fileview/               # StructurePane, HistoryPane
│  │  │  ├─ job/                    # JobProgress, JobControls
│  │  │  ├─ providers/              # CredentialList, AddCredentialForm
│  │  │  └─ ui/                     # shadcn/ui primitives, PanelBoundary
│  │  ├─ hooks/                     # useJobStream, useGuideStream, useChatStream (stretch)
│  │  ├─ lib/                       # api client, query keys, formatters
│  │  └─ tests/                     # Playwright end-to-end
│  │
│  └─ api/                          # TIER 2: Fastify API + worker
│     ├─ src/
│     │  ├─ server.ts               # api entrypoint
│     │  ├─ worker.ts               # worker entrypoint
│     │  ├─ routes/                 # route definitions + Zod schemas
│     │  ├─ controllers/            # HTTP <-> domain mapping
│     │  ├─ services/               # auth, credential, repo, job, result, github
│     │  ├─ pipeline/               # orchestrator, steps, retriever, state machine
│     │  ├─ modules/                # adapters: architecture, evidence (+ upstream code or CLI wrappers)
│     │  ├─ verifier/               # deterministic claim verification rules
│     │  ├─ db/                     # drizzle schema, migrations, repositories
│     │  ├─ plugins/                # auth, rate limit, security headers, error handler
│     │  └─ config/                 # env parsing and caps
│     └─ tests/
│
├─ packages/
│  ├─ shared/                       # Zod schemas, types, error codes, event types
│  ├─ model-service/                # ModelService, adapters (gemini, groq, openrouter, openai-compatible, ollama)
│  ├─ prompts/                      # versioned prompts, schemas, meta, CHANGELOG
│  │  ├─ claim_draft/ era_summary/ module_summary/ onboarding_guide/ ask_repo/ _shared/
│  └─ utils/                        # crypto, redact, token estimate, ignore rules, url-safety, logger
│
├─ eval/                            # evaluation harness, ground-truth files, results tables
│  ├─ repos.json  ground_truth/  run.ts  reports/
├─ fixtures/                        # tiny test repositories, planted-attack repos
├─ docs/                            # PRD, TRD, TECH_STACK, SYSTEM_ARCHITECTURE, BYOK_SPEC, specs, ADRs
│  ├─ DECISIONS.md  tasks/
├─ scripts/                         # backup, seed, key generation helpers
├─ .github/workflows/               # ci.yml, security.yml, backup.yml
├─ docker/                          # Dockerfile(s), compose files
├─ docker-compose.yml
├─ AGENTS.md                        # rules for coding agents
├─ .env.example
└─ pnpm-workspace.yaml
```

Separation rules: `apps/web` may import only from `packages/shared`; `apps/api` may import all packages; `packages/prompts` contains text and schemas only (no logic); `packages/utils` has no network access.

---

## 10. Critical Failure Modes and Mitigations

| # | Failure | Effect | Mitigation |
|---|---|---|---|
| 1 | **Model call timeout** (provider slow or hung) | Step stalls | 60-second hard timeout; retry up to 3 times with exponential backoff and jitter; then `PROVIDER_UNAVAILABLE` handling: fallback credential, otherwise pause. Reduce prompt size on repeated timeouts |
| 2 | **Rate limit (short)** (HTTP 429) | Calls rejected | Honour `Retry-After`; backoff; lower concurrency automatically; token-bucket per job |
| 3 | **Quota exhausted (daily or monthly)** | Cannot continue | Pause job as `paused_rate_limited`; keep progress; message with Resume, Switch credential, Cancel; show estimate before runs; caps on calls |
| 4 | **Invalid key or retired model** | All calls fail | Validate on save; clear error message; ask the user to change the key or model; never retry blindly |
| 5 | **Bad model output** (invalid JSON, wrong shape) | Unusable result | Schema validation, one stricter retry, then mark the step failed (never accept); job continues with other steps |
| 6 | **Hallucinated claims** | False history | Claims must cite ids present in the prompt; deterministic verifier drops unsupported claims; only verified receipts are shown |
| 7 | **Context too long** | Provider rejects request | Token budgeting; on `CONTEXT_TOO_LONG` repack smaller and retry once |
| 8 | **Browser network disconnect** (SSE drops, tab closed, laptop sleeps) | UI loses updates | Job runs server-side regardless; browser auto-reconnects with `Last-Event-ID` and replays missed events; 30-second polling fallback; returning later shows the stored state |
| 9 | **Server restart or free-tier sleep mid-job** | Worker process killed | Checkpoint after every step; heartbeat; on startup mark orphaned `running` jobs as resumable and offer or automatically attempt resume; polling traffic during active jobs keeps the service awake |
| 10 | **Cold start delay** | First request about a minute slow | "Waking up the server" UI state; open the app before demos |
| 11 | **Database asleep or briefly unavailable** | Connection errors | Neon resumes in a short time; connection retry with backoff; health route does not use the database; long polling intervals protect compute hours |
| 12 | **Storage cap reached** (1 GB) | Writes fail | Retention limits, delete clones, per-user caps, storage meter; fail with a clear message instead of corrupting data |
| 13 | **GitHub rate limit or API error** | Missing PR and issue evidence | Authenticated requests, ETag caching, backoff; pause if needed; label evidence as incomplete rather than guessing |
| 14 | **Clone too large or slow** | Memory or time exhaustion | Size check before cloning; depth limits; timeouts; memory cap; reject with a clear message |
| 15 | **Out of memory on free host** | Process crash | Small caps, streaming file reads, concurrency 1 to 2; Plan B (GitHub Actions runner) or Plan C (local Docker) if the spike shows it is needed |
| 16 | **Duplicate submissions** (double click, retry) | Two jobs, double cost | `Idempotency-Key` header on job creation; one running job per user |
| 17 | **Two workers claim the same job** | Duplicate work | pg-boss locking; step-level idempotency keys |
| 18 | **User deletes key mid-job** | Calls fail | Job moves to `failed` with `CREDENTIAL_DELETED`; partial results kept |
| 19 | **Prompt injection in repository text** | Manipulated output | Delimiters, untrusted-data rule, no tool execution, verifier, adversarial tests |
| 20 | **Key leakage** | Serious security incident | Encryption, redaction, no key in prompts, logs, or browser; tests; no raw provider errors shown |
| 21 | **Provider outage or API change** | Calls fail | Adapter isolation and contract tests; second provider fallback; AI-free mode (graph and raw evidence still shown); pre-analyzed demo data |
| 22 | **Free-tier policy change** (host or database changes limits) | Deployment disrupted | Everything runs with `docker compose`; documented fallback plans; backups and exportable demo data |
| 23 | **Optional vector search returns weak matches** (stretch feature) | Poor answers | Hybrid retrieval with deterministic path lookup; relevance threshold; "not enough evidence" answer allowed; citation check |

### 10.1 Graceful degradation ladder
1. Full results with AI explanations.
2. Some steps failed: show verified items, mark others "not explained yet" with a "Generate" button.
3. AI unavailable: **AI-free mode** with graph, entry points, hotspots and raw linked evidence.
4. Backend asleep: frontend shows a wake-up state and retries.

---

## 11. Build Order (rapid-build path)

Aligned with the PRD timeline and the Codex credit deadline (January 11, 2027):

1. Repository skeleton: monorepo, CI, Docker Compose, lint, tests.
2. Database schema and migrations; encryption and redaction utilities.
3. Auth (GitHub OAuth) and credential routes (BYOK).
4. Model Service with the OpenAI-compatible adapter and contract tests.
5. Job system: queue, state machine, SSE events, checkpoints.
6. Ingestion: clone, filter, facts, history, evidence ids.
7. Module adapters and prompts for module summaries and onboarding guide.
8. Claim drafting and the verifier.
9. File records and result endpoints.
10. Dashboard pages: repos, job progress, architecture, hotspots, case files, File View.
11. Remaining provider adapters, estimates and caps, AI-free mode.
12. Stretch: vector Q&A, GitHub App incremental updates.

---

## 12. Open Items

| # | Item | Resolve |
|---|---|---|
| 1 | Runtime and interface of the two upstream modules | Phase 1 spike |
| 2 | Memory and time of analysis on the free host (decides Plan A, B, or C) | Phase 1 spike |
| 3 | pgvector availability on the chosen Neon plan *(verify)* | Only if the stretch feature is pursued |
| 4 | Whether optional streamed guide text is worth the complexity | Phase 3 |
| 5 | Auth and session library choice | Phase 2 ADR |
| 6 | Whether to use the Vercel AI SDK for the stretch chat UI | Only if the stretch feature is pursued |
| 7 | Current terms of Vercel Hobby and GitHub Actions on public repositories *(verify)* | Before building |
