# System Architecture: Trace Harbor

|||
|---|---|
|**Version**|0.2 (planning stage; simplified MVP)|
|**Date**|December 19, 2026|
|**Owner**|Siddiq (solo developer, final-year college project)|
|**Related**|`PRD.md`, `TRD.md`, `DATABASE_SCHEMA.md`, `README.md`, `Explanation/TECH STACK EXPLAINED.md`|

> Scope: the MVP described in `PRD.md`. Trace Harbor reuses my existing project [ColdCase](https://github.com/SidhCodez/ColdCase) for history and adds a small architecture map module, GitHub sign-in, PostgreSQL storage, and the File View.

---

## 1. Three-Tier Overview

```mermaid
flowchart LR
    DEV["Developer"] -->|HTTPS| UI

    subgraph FE["Frontend Tier — React 18 + Vite + Tailwind (reuse ColdCase apps/web)"]
        UI["Sign in · Add repo (URL or picker) · Job status · Architecture Map · Hotspots / Case files · File View"]
    end

    subgraph BE["Backend Tier — Node.js + Express API + job runner (one process)"]
        API["REST API · GitHub OAuth · sessions"]
        RUN["In-process job runner (one job at a time)"]
        CLONE["Temporary clone + cleanup"]
        MAP["Map module (new): file tree, imports (JS/TS + Python), entry points"]
        HIST["History module: reuse ColdCase pipeline"]
        MODEL["Model adapter: one OpenAI-compatible client"]
        API --> RUN
        RUN --> CLONE
        RUN --> MAP
        RUN --> HIST
        MAP --> MODEL
        HIST --> MODEL
    end

    subgraph DB["Database Tier — PostgreSQL (Neon free or local Docker)"]
        PG[("users · sessions · analyses (JSONB map + history) · ai_calls · github_cache")]
    end

    GH["GitHub: OAuth App, git clone, REST API"]
    LLM["Free OpenAI-compatible endpoint or local Ollama"]

    UI <-->|"REST JSON + status polling"| API
    API <--> PG
    RUN <--> PG
    API <-->|"OAuth, repo list, metadata"| GH
    CLONE <-->|"git clone (public, temporary)"| GH
    MODEL --> LLM
```

- **Frontend:** the existing ColdCase React 18 + Vite + Tailwind app. Add GitHub sign-in, repo intake, job status polling, the architecture graph (React Flow), and the File View. No Next.js.
- **Backend:** the existing ColdCase Express worker, extended into the API tier. One process runs the API and the single-slot job runner. No Fastify, no pg-boss, no Redis.
- **Database:** PostgreSQL on Neon free or Postgres in Docker. One small schema stores the map and the ColdCase snapshot as JSONB. No vector store, no embeddings.

---

## 2. What Already Exists (ColdCase Baseline)

ColdCase is my own TypeScript monorepo (~4,000 lines) and is reused, not rebuilt:

| Part | What it has |
|---|---|
| `packages/core` | Zod schemas, `quoteCheck`, confidence tiers, invariants. |
| `packages/pipeline` | 14-step pipeline exposed as `runPipeline()`: ingest, hotspots, history, blame, GitHub PR/issue link, evidence ledger, pack, claims (Groq), verify, confidence, summary (Gemini), persist, export, invariants. Uses sql.js SQLite and local disk cache. |
| `apps/worker` | Express server: `POST /analyze`, `GET /job/:id`, `GET /snapshot/:owner/:repo`; in-memory jobs; rate limit; daily cap. |
| `apps/web` | React 18 + Vite + Tailwind viewer: landing, case page, file page; reads JSON snapshots. |
| `eval/` | Evaluation harness and recorded results. |

### Trace Harbor work items on ColdCase

1. Remove the silent mock/fake fallback when AI keys are missing.
2. Label inferred claims as guesses and cap them at LOW confidence.
3. Fix hotspot contributor count (currently adds commit SHAs instead of authors).
4. Return the snapshot object; accept a provided clone path; stop using fixed `.cache/repos` and `data/demo` paths.
5. Replace direct Groq (`groq-sdk`) and Gemini (`@google/genai`) calls with one OpenAI-compatible adapter; remove the outdated `gemini-1.5-pro` default.
6. Replace SQLite/local snapshot files with PostgreSQL JSONB; keep job state in the database.
7. Add pipeline/API tests and a LICENSE file (planned MIT).

---

## 3. Monorepo Layout

The Trace Harbor build can either live in one monorepo that imports ColdCase packages, or copy the needed ColdCase packages into a workspace. Recommended layout:

```
trace-harbor/
  apps/
    web/                 # React 18 + Vite + Tailwind (reuse ColdCase apps/web)
    api/                 # Express API + in-process job runner (reuse ColdCase apps/worker)
  packages/
    core/                # ColdCase core: schemas, quoteCheck, confidence (reused)
    pipeline/            # ColdCase pipeline, adapted (reused)
    map/                 # NEW: architecture map module (imports, entry points, summaries, guide)
    model/               # NEW: one OpenAI-compatible adapter over fetch
    prompts/             # Prompt templates (claims, era summary, module summary, onboarding guide)
    shared/              # Shared types, error codes, caps/config
  db/
    migrations/          # Plain SQL migrations
  docker-compose.yml
  .env.example
```

Rules:

- Keep ColdCase's package boundaries and naming where possible.
- Any change to ColdCase code is small and tested; no rewrite in another framework.
- No Understand-Anything plugin or code is included.

---

## 4. Request and Data Flow

### 4.1 Sign in and add a repository

```mermaid
sequenceDiagram
    actor U as User
    participant W as React web
    participant A as Express API
    participant G as GitHub
    participant P as PostgreSQL
    participant R as Job runner

    U->>W: Sign in with GitHub
    W->>A: GET /auth/github
    A->>G: OAuth authorize (redirect)
    G->>A: callback with code
    A->>G: exchange code for token + user
    A->>P: upsert user, insert session
    A->>W: set signed HTTP-only cookie, redirect
    U->>W: Paste repo URL or pick from repo list
    W->>A: POST /api/analyses
    A->>G: check repo metadata and size cap
    A->>P: insert analyses row (status=queued)
    A->>R: wake job runner
    A-->>W: 202 { id }
    loop while queued or running
        W->>A: GET /api/analyses/:id
        A->>P: read status + progress_step
        A-->>W: status + progress_step
    end
```

### 4.2 Analysis job

The job runner runs one job at a time:

1. Mark the row `running` and record `progress_step` after each stage.
2. Clone the public repository once into a fresh temporary directory (`/tmp/trace-harbor/<analysis-id>`), depth-limited (proposed `--depth=100`), after size checks.
3. **Facts (no model):**
   - ColdCase history steps: hotspots, history, blame, GitHub PR/issue link, evidence ledger (using the shared clone).
   - Map module: filtered file tree, imports/dependency edges for JS/TS and Python, entry points.
4. **AI text (one adapter):**
   - ColdCase claims per hotspot (proposed top 5–8) and repository era summary.
   - Map module: short module summaries (cap ~10–15 modules) and one onboarding guide.
   - Respect `MAX_MODEL_CALLS_PER_JOB` (proposed 30). Log usage in `ai_calls`.
5. **Verify (no model):** ColdCase `quoteCheck` + invariants. Unsupported stated claims are dropped; inferred claims stay labeled and capped at LOW. If AI is unavailable, the map facts and raw history are still saved and AI text is marked unavailable/failed.
6. Save `architecture` JSONB and `history_snapshot` JSONB (and warnings) on the `analyses` row; mark `completed` (or `failed` with error code/message).
7. Delete the temporary clone in a `finally` block.

### 4.3 File View

Stored data only; no model call:

- **Structure pane:** module, imports, imported_by, entry-point flag from `analyses.architecture`.
- **History pane:** hotspot rank/change count, case narrative, claims, referenced evidence, confidence mix from `analyses.history_snapshot`.
- If the path is not a hotspot: `history: { analyzed: false, reason: "not a hotspot" }`.

---

## 5. Components and Responsibilities

### 5.1 Frontend (`apps/web`)

| Concern | Implementation |
|---|---|
| Framework | React 18 + Vite + TypeScript + Tailwind (reuse ColdCase) |
| Graph | React Flow for the dependency graph |
| Data fetching | Plain `fetch` + small hooks; polling every 2–3 s only while a job is queued/running |
| Pages | `/` landing/sign-in/repo intake, `/repos` list, `/repos/:id` status, `/repos/:id/architecture`, `/repos/:id/hotspots`, `/repos/:id/cases/:path`, `/repos/:id/files/*path` (File View) |
| State | Local component state; no TanStack Query, Zustand, or shadcn requirement |
| Privacy | Show notice that code snippets go to the configured model provider |

### 5.2 Backend (`apps/api`)

| Concern | Implementation |
|---|---|
| Framework | Node.js LTS + Express + Zod (reuse ColdCase worker) |
| Auth | GitHub OAuth App; signed HTTP-only secure cookie; server-side `sessions` row; CSRF protection on write routes |
| GitHub access | User's OAuth token for API reads where available, else server `GITHUB_TOKEN`; Octokit with ETag caching in `github_cache` |
| Jobs | One in-process runner; DB status/progress; on startup mark stale `queued`/`running` rows as failed/interrupted |
| Caps | Configurable env vars: repo size, file count, hotspots, commits, model calls, job time, daily jobs per user |
| Logging | pino with redaction of keys, tokens, cookies |
| Health | `GET /health` without database calls |

### 5.3 Model adapter (`packages/model`)

- Plain TypeScript `fetch` calling `POST {LLM_BASE_URL}/chat/completions`.
- Configured by `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, optional `LLM_MODEL_GUIDE`.
- Works with Groq, Gemini's OpenAI-compatible endpoint, OpenRouter free models, or local Ollama.
- Normalized errors: `AI_NOT_CONFIGURED`, `RATE_LIMITED`, `QUOTA_EXHAUSTED`, `INVALID_KEY`, `MODEL_NOT_FOUND`, `CONTEXT_TOO_LONG`, `PROVIDER_UNAVAILABLE`, `BAD_OUTPUT`.
- No mock/fake fallback. Missing config or failed calls surface a clear status.

### 5.4 Map module (`packages/map`, new)

- Static facts: filtered file tree, imports for `.js/.jsx/.ts/.tsx/.py`, entry points, reverse edges (`imported_by`).
- Ignore rules: reuse ColdCase's `shouldIgnoreFile`, plus binaries, lock files, `node_modules`, `vendor`, `dist`, `build`, `.venv`, files > 200 KB, secret-like files.
- AI text: module summaries and onboarding guide on top of facts.
- Output shape (proposed): `{ version, commit_sha, files, modules, guide_markdown, warnings }`.

### 5.5 History module (`packages/pipeline`, reused ColdCase)

- Runs on the shared clone and returns the ColdCase `Snapshot` object (same `@coldcase/core` schema).
- Trust rules: stated claims need a verbatim quote passing `quoteCheck`; inferred claims labeled and capped at LOW; no valid evidence → "no recorded reason found".

---

## 6. API Surface

All routes under `/api` except `/health` and `/auth/*`. Auth required unless noted. Every analysis route checks ownership.

| Group | Routes |
|---|---|
| Health (public) | `GET /health` |
| Auth | `GET /auth/github`, `GET /auth/github/callback`, `POST /auth/logout`, `GET /api/me` |
| GitHub | `GET /api/github/repos` (signed-in user's public repos for the picker) |
| Analyses | `POST /api/analyses`, `GET /api/analyses`, `GET /api/analyses/:id`, `DELETE /api/analyses/:id` |
| Results | `GET /api/analyses/:id/architecture`, `GET /api/analyses/:id/history`, `GET /api/analyses/:id/files?path=...` |
| Usage (optional) | `GET /api/analyses/:id/usage` |

---

## 7. Failure Modes

| Failure | Behavior |
|---|---|
| No model configured | Job still saves map facts and raw history; AI parts marked unavailable; UI explains why |
| Free quota/rate limit hit | Retry short 429s with backoff; on quota exhaustion stop AI steps, save partial results, mark AI text failed |
| Invalid model JSON | Validate with Zod; retry once; then mark that AI step failed |
| Model name retired | Normalized `MODEL_NOT_FOUND`; message names the env setting to change |
| Model output hallucinates history | Stated claims fail quote-check and are dropped; inferred claims capped at LOW; receipts link to sources |
| Prompt injection in repo text | Repo text delimited as untrusted data; no actions/tools from model output; evidence IDs checked |
| Job crashes or server restarts | Temporary clone removed on startup; stale `queued`/`running` rows marked failed/interrupted; user can retry |
| Repo too big / unsupported | Rejected before clone with clear message; caps configurable |
| Temporary directory left behind | Cleaned at job end (`finally`) and on startup |
| Free host sleeps / cold starts | Local Docker is primary demo path; saved demo snapshots; browser polls only while a job is active |
| GitHub API rate limit | ETag caching in `github_cache`; authenticated requests; degrade gracefully when PRs/issues unavailable |
| Session/cookie tampering | Signed cookie validated server-side against `sessions` row |

---

## 8. Deployment and Operations

### 8.1 Local (primary demo path)

`docker compose up` runs:

- `web` — Vite build/preview (or dev server)
- `api` — Express API + in-process job runner
- `postgres` — local Postgres
- `ollama` — optional local model (profile/optional service)

Include `git` in the API image. Mount no host credentials.

### 8.2 Optional free hosting

| Piece | Free option | Notes |
|---|---|---|
| Frontend | Cloudflare Pages or Vercel (static Vite build) | Keep light |
| API + worker | Render free web service (one Docker service) | Sleeps after idle; ~1 min cold start; ephemeral disk; limited RAM/CPU |
| Database | Neon free | 1 GB storage, 100 compute-hours/month, sleeps after 5 min idle; no card |
| GitHub OAuth App | Free | No card |

No paid plan or payment method on any service. Pre-analyzed demo results must be committed/kept so the viva does not depend on free quotas or host wake-up.

---

## 9. Security and Privacy Summary

- HTTPS except local dev; signed, HTTP-only, secure session cookie; CSRF on write routes.
- Ownership check on every analysis query (cross-user access returns 404).
- GitHub OAuth scopes minimal; public repositories only; tokens never sent to browser.
- Model key stays in server env; never logged or returned by API.
- Clone is temporary, never executed, size/time limited, deleted after the job.
- Secret-like files excluded from prompts; common secret patterns redacted.
- Only `github.com` repo URLs accepted (SSRF-safe); repo text is untrusted input.
- Users can delete their analyses (removes stored map/snapshot).
- BYOK (encrypted user keys) is deferred post-MVP; see `Implentations/BYOK-SPEC.md`.

---

## 10. Build Order

1. **Phase 1 spike:** clone one small repo into a temp folder; extract imports/entry points; point ColdCase LLM calls at one adapter; measure calls/tokens/time; confirm GitHub OAuth app works.
2. **ColdCase fixes:** remove mock fallback; cap inferred claims at LOW; fix hotspot author bug; return snapshot; accept clone path.
3. **Database:** Postgres schema + SQL migrations + `pg` access; store map/history JSONB.
4. **Auth + API:** GitHub OAuth, sessions, user repo list, analyses routes, polling, ownership checks.
5. **Job runner:** shared temp clone, map facts + ColdCase pipeline + map AI text, save, cleanup, caps.
6. **Map module:** JS/TS + Python import parser, entry points, module summaries, guide prompt.
7. **Frontend:** extend ColdCase web: sign-in, add repo (URL/picker), repo list/status, architecture graph, case pages, File View.
8. **Safety & limits:** URL validation, filters, redaction, daily cap, usage log.
9. **Tests & evaluation:** unit/pipeline/API tests, eval results, saved demo snapshots.
10. **Packaging:** Dockerfile, docker-compose, `.env.example`, self-host README, MIT LICENSE.

---

## 11. Out of Scope (Deferred)

Understand-Anything plugin/code; GitHub App/webhooks/incremental updates; private repos; BYOK UI/encrypted keys; separate provider SDKs/5-provider UI; pg-boss/Redis/pause-resume; SSE/live streaming; pgvector/embeddings/chat; PR-Agent; teams/RBAC/audit logs; monorepos/large repos.
