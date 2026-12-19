# Tech Stack: Trace Harbor (100% Free)

|||
|---|---|
|**Version**|0.2 (planning stage; simplified MVP)|
|**Date**|December 19, 2026|
|**Owner**|Siddiq (solo developer, final-year college project)|
|**Related**|`README.md`, `DOCS/PRD.md`, `DOCS/TRD.md`, `DOCS/SYSTEM_ARCHITECTURE.md`, `DOCS/DATABASE_SCHEMA.md`|
|**Budget rule**|**$0. No paid plan, no trial that converts to paid, and no payment method added to any service.**|

> **How to trust this document.** Items marked **[checked Dec 2026]** were checked against provider documentation while writing this. Items marked **[verify]** must be confirmed on the official site before you depend on them, because free tiers change often. Everything can run locally with Docker (section 8).

---

## 1. Free-Only Rules

1. **Never add a credit card or payment method** to any service. If a platform demands a card, it is not on the list.
2. **Prefer open-source tools** (MIT, Apache-2.0, BSD, PostgreSQL license).
3. **Prefer platforms that stop or sleep when limits are hit**, not ones that bill overages.
4. **Everything must be reproducible locally** with `docker compose`, so a free tier disappearing never kills the project.
5. **Model access is server-configured** by environment variables (free endpoint or local Ollama). BYOK is deferred post-MVP.
6. **Check each license** before adding a dependency.

---

## 2. Stack at a Glance

Reuse my existing [ColdCase](https://github.com/SidhCodez/ColdCase) stack and extend it.

|Layer|Choice|License / Plan|Cost|
|---|---|---|---|
|Language|TypeScript everywhere|Apache-2.0|$0|
|Frontend|React 18 + Vite + Tailwind CSS (reuse ColdCase `apps/web`)|MIT|$0|
|Graph visualization|React Flow (xyflow)|MIT|$0|
|Backend runtime|Node.js (current Active LTS) [verify version]|MIT-style|$0|
|Backend framework|Express + Zod (reuse ColdCase `apps/worker`)|MIT|$0|
|Auth|GitHub OAuth App + signed HTTP-only session cookie|free|$0|
|Database|PostgreSQL via **Neon Free plan**, or local Postgres in Docker|PostgreSQL license; free plan|$0|
|DB access|Plain SQL with `pg`; SQL migrations committed to repo|MIT|$0|
|Jobs|In-process single runner + DB status row; browser status polling|built in|$0|
|GitHub access|`git` CLI + Octokit (`@octokit/rest`, MIT)|GPL-2.0 (git tool) / MIT|$0|
|Dependencies|`simple-git` (ColdCase already uses it), `sql.js` removed from persistence path|MIT|$0|
|Code analysis (map)|Own small static import parser for JS/TS + Python; optional Tree-sitter (MIT)|MIT|$0|
|Model access|**One OpenAI-compatible adapter over plain `fetch`**; env-configured free endpoint or local Ollama|MIT (Ollama)|$0 for you|
|Prompts|Versioned Markdown files in `packages/prompts`|—|$0|
|Testing|Vitest (core/pipeline/API), Playwright optional (E2E)|MIT / Apache-2.0|$0|
|Code quality|ESLint, Prettier, `tsc --strict`|MIT|$0|
|Logging|pino with redaction|MIT|$0|
|CI/CD|GitHub Actions (public repo)|free for public repos [verify]|$0|
|Frontend hosting (optional)|Cloudflare Pages or Vercel Hobby|free plan [verify terms]|$0|
|Backend hosting (optional)|Render free web service (API + worker in one service)|free plan [checked Dec 2026]|$0|
|Local / self-host|Docker + docker-compose|Docker Engine Apache-2.0|$0|
|AI coding tools|Codex (existing credit ends Jan 11, 2027), OpenCode, Antigravity|credit / free tools|$0 more|

**Not used in the MVP:** Next.js, Fastify, Drizzle, shadcn/ui, Zustand, TanStack Query, pg-boss, Redis, SSE, pgvector, separate provider SDKs (`groq-sdk`, `@google/genai`), GitHub App/webhooks, BYOK UI/encryption, Understand-Anything plugin or code. See `DOCS/PRD.md` section 14 ("Out of Scope").

---

## 3. Frontend (Tier 1)

|Part|Choice|Why|
|---|---|---|
|Framework|**React 18 + Vite + TypeScript** (reuse ColdCase `apps/web`)|Already exists in ColdCase; no rewrite into Next.js|
|Styling|**Tailwind CSS** (already used in ColdCase)|Consistent, no cost|
|Graph view|**React Flow** for the dependency graph|Interactive, pan and zoom, custom nodes|
|Data fetching|Plain `fetch` + small hooks|Simple; no TanStack Query needed|
|Job progress|Poll `GET /api/analyses/:id` every 2–3 s **only while a job is active**|No SSE; avoids waking free hosts/compute when idle|
|Markdown display|`react-markdown`|Shows onboarding guide and summaries|
|Code display|`shiki` or a small highlighter (MIT)|File View code snippets|
|Icons|`lucide-react` (MIT)|—|

Pages are listed in `DOCS/TRD.md` section 3.8. Stored-result pages and File View make no model calls.

---

## 4. Backend (Tier 2)

|Part|Choice|Why|
|---|---|---|
|Runtime|**Node.js, current Active LTS** [verify at nodejs.org]|Same language as ColdCase|
|Web framework|**Express** (reuse ColdCase worker)|Already used; no Fastify rewrite|
|Validation|**Zod** on requests and model output|ColdCase already uses Zod schemas|
|API style|REST + JSON; status polling|Simple to document and test|
|Config|Environment variables; `.env.example` committed with empty values|Required for self-hosting and security|
|Logging|**pino** with redaction list (keys, tokens, cookies)|Fast; redaction built in|
|Rate limiting|Small in-memory middleware (ColdCase already has basic rate limiting)|Enough for one instance|
|Sessions|Signed, HTTP-only, secure cookie + `sessions` table|No paid auth service|
|Security headers|Helmet or equivalent middleware, CORS locked to frontend origin|Standard hardening|
|HTTP client|Native `fetch`|No extra dependency|
|GitHub API|**Octokit** (`@octokit/rest`, MIT) with ETag caching|Already used in ColdCase pipeline|

### 4.1 Monorepo layout

Trace Harbor keeps ColdCase's workspace structure and adds packages:

```
trace-harbor/
  apps/
    web/          # React 18 + Vite + Tailwind (reuse ColdCase apps/web)
    api/          # Express API + in-process job runner (reuse ColdCase apps/worker)
  packages/
    core/         # ColdCase core: schemas, quoteCheck, confidence, invariants (reused)
    pipeline/     # ColdCase pipeline, adapted (reused)
    map/          # NEW: architecture map module
    model/        # NEW: one OpenAI-compatible adapter over fetch
    prompts/      # Prompt templates
    shared/       # Shared schemas, types, error codes, caps
  db/migrations/  # Plain SQL migrations
  docker-compose.yml
```

Use npm or pnpm workspaces (ColdCase already uses npm workspaces).

---

## 5. Job Runner (no queue service)

|Part|Choice|Why|
|---|---|---|
|Queue|Row in `analyses` with `status`/`progress_step`|One job at a time; no pg-boss/Redis needed|
|Trigger|API wakes the in-process runner directly when a job is queued|No polling loop keeps Neon awake|
|Concurrency|1 job at a time|Free hosts have little CPU and memory|
|Recovery|On startup, mark stale `queued`/`running` rows as failed/interrupted|Free hosts can restart or sleep|
|Progress|`progress_step` updated after each stage; browser polls while active|Simple and robust|
|Pause/resume|Not in MVP (future work)|Adds checkpointing complexity|

**Free-tier interaction (Neon compute time).** Neon scales compute to zero after 5 minutes without activity and gives 100 compute-hours per project per month **[checked Dec 2026]**. Avoid background polling that keeps the database awake:

- No constant DB polling loop; wake the runner on job creation.
- Browser polls only while a job is queued/running.
- Keep `/health` free of database calls.

---

## 6. Database (Tier 3)

|Part|Choice|Why|
|---|---|---|
|Database|**PostgreSQL on Neon free plan**|Free plan has no time limit; per project: 1 GB storage and 100 compute-hours/month; sleeps after 5 min idle; no card **[checked Dec 2026]**|
|Why not Render free Postgres|It **expires 30 days after creation** **[checked Dec 2026]**||
|Why not Supabase free|Free projects can pause after inactivity; usable as backup [verify]||
|Access layer|Plain SQL via **`pg`** + committed SQL migrations|Smallest dependency; schema is 5 tables|
|Local development|Postgres in Docker (`postgres` image)|Free and identical to production|
|Large blobs|Store map + ColdCase snapshot as `jsonb` on `analyses`|Fits 1 GB cap for small repos with retention limits|

Storage discipline (1 GB is a hard cap on Neon free; writes fail rather than bill **[checked Dec 2026]**):

- Store facts and verified results, not repository copies.
- Delete clones after each job.
- Per-user analysis limit (proposed: 10) + delete button.
- Prune expired `github_cache` rows and sessions.

Schema: `DOCS/DATABASE_SCHEMA.md`.

---

## 7. Authentication, GitHub and Analysis Tools

|Part|Choice|Notes|
|---|---|---|
|Sign-in|**GitHub OAuth App** (free to create)|College requirement; public repositories only in MVP|
|OAuth library|Small maintained OAuth helper or plain OAuth code with state check [verify packages]|Do not hand-roll token signing|
|Sessions|Signed HTTP-only secure cookie + `sessions` table; CSRF token on write routes|—|
|GitHub data|Octokit + ETag `If-None-Match` cached in `github_cache`|Saves rate limit|
|Repo intake|Paste public GitHub URL **or** pick from user's public repos|No GitHub App/webhooks in MVP|
|Clone|`git` CLI in Docker image, temporary directory per job, depth limit (proposed `--depth=100`), size check first|Never execute repo code; delete after job|
|Git history/blame|`git log`, `git blame` via CLI (ColdCase `simple-git`/pipeline)|Already implemented|
|Language parsing (map)|Own small parser for JS/TS + Python imports; optional **Tree-sitter** (MIT) if needed|Deterministic, not model-generated|
|File filtering|ColdCase `shouldIgnoreFile` + additions (`ignore` package MIT if useful)|Skip binaries, lock files, build dirs, large/secret-like files|
|Secret redaction before prompts|Own regex rule list (patterns informed by gitleaks rules, MIT)|Never log values|
|Token counting|Character-based estimate; use provider-returned usage when available|No paid token APIs|
|Hotspot scoring|Plain code over `git log` (already in ColdCase)|Deterministic and testable|

---

## 8. AI Layer (free for the project)

|Part|Choice|Notes|
|---|---|---|
|Model adapter|One package (`packages/model`) wrapping `POST {LLM_BASE_URL}/chat/completions` over plain `fetch`|Works with Groq, Gemini OpenAI-compatible endpoint, OpenRouter free models, local Ollama|
|Configuration|`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, optional `LLM_MODEL_GUIDE` in `.env`|Model names are editable text, never hard-coded (free models change/retire)|
|Provider SDKs|None — remove `groq-sdk` and `@google/genai` usage|One adapter, one place to change|
|Structured output|JSON mode when available; always validate with **Zod**|Retry once on invalid output|
|Prompts|Versioned Markdown files in `packages/prompts`; record prompt version + model with output|Shared rules: cite evidence IDs; repo text is data not instructions|
|No fake fallback|If AI is missing/fails, mark step failed/unavailable and keep map facts + raw history|Protects "evidence or silence" promise|
|Caps|Top 5–8 hotspots; ~100–200 commits per file; max evidence chars per claim; max model calls per job ~20–30; reuse cache|Keeps within free daily quotas|
|Local model option|**Ollama** (MIT) with a small instruction-tuned code model|Privacy demos and offline fallback; slower/weaker|
|Demo safety|Pre-analyze and save 2–3 demo repositories' results in the repo|Viva never depends on quotas/network|
|Evaluation harness|Reuse ColdCase `eval/` TypeScript CLI; writes a results table|No paid eval platform|

For your own runs, use free tiers (Groq, Google AI Studio/Gemini, OpenRouter free models) or local Ollama, and check current limits in each provider console because they change often.

---

## 9. CI/CD, Hosting and Operations (optional, free)

|Piece|Primary choice|Free-tier facts to design for|
|---|---|---|
|Frontend|**Cloudflare Pages** or **Vercel Hobby**|Static Vite build; Hobby is personal/non-commercial [verify terms]|
|API + worker|**Render free web service** (one Docker service)|Sleeps after 15 min idle (~1 min wake); 750 instance hours/month; ephemeral disk; may restart anytime; ~512 MB RAM/limited CPU [verify]; no card **[checked Dec 2026]**|
|Database|**Neon Free**|See section 6|
|Source control / CI|GitHub public repo + GitHub Actions|Free for public repositories [verify]|
|Domain|Free subdomains (`*.pages.dev`, `*.vercel.app`, `*.onrender.com`)|No domain purchase|
|Local / demo path|Docker Compose on your laptop|**Primary demo path**|

- Cold start after idle: show "waking up the server" in UI; open the app a few minutes early before the viva.
- Ephemeral disk: clones are temporary anyway; everything important is in Neon.
- Hosts that require a payment method are excluded (e.g., Cloud Run, Fly.io, Oracle Cloud, Railway after trial) [verify current terms].

---

## 10. Local Development and Self-Hosting

|Part|Choice|
|---|---|
|Containers|**Docker** and **docker-compose**|
|Compose services|`web`, `api` (with in-process runner), `postgres`, optional `ollama`|
|One-command start|`docker compose up`|
|Config|`.env.example` with empty values (GitHub OAuth client id/secret, `GITHUB_TOKEN`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, `DATABASE_URL`, caps)|
|Local model|`ollama` container or host install|
|Runtime manager|`nvm` or `fnm`; package manager npm/pnpm|

---

## 11. Free-Tier Limits Summary (design constraints)

|Service|Limit that matters|Design response|
|---|---|---|
|Render free web service|Sleeps after 15 min idle; ephemeral disk; may restart anytime; small memory|Local Docker primary; saved demo results; poll only while job active; small caps; data in Neon|
|Neon Free|1 GB storage; 100 compute-hours/month; sleeps after 5 min idle; writes fail over cap|Retention limits; no DB polling loop; health check without DB|
|Cloudflare Pages / Vercel Hobby|Personal/non-commercial use; build/bandwidth limits [verify]|Light static frontend; API elsewhere|
|GitHub (public repo + OAuth)|API rate limits; Actions free for public repos [verify]|Authenticated, cached, conditional requests; Octokit ETag cache|
|Model providers (free tiers)|Per-day/minute quotas; model names change|Caps, caching, env-configured models, clear partial results|
|Codex credit|Expires January 11, 2027|Finish docs + spike by Dec 31; build vertical slice Jan 1–11|

---

## 12. Setup Checklist (all free, no card)

1. Use the public GitHub repo; enable Dependabot alerts; add CI workflow (lint, test, typecheck).
2. Create a **GitHub OAuth App** (sign-in; public repos).
3. Create a **Neon** free project (or use local Postgres in Docker); keep `DATABASE_URL` in local `.env` only.
4. Get a free model key (Groq / Google AI Studio / OpenRouter free) or install **Ollama** locally; put values in local `.env`.
5. Optional deploy: Cloudflare Pages/Vercel for the Vite frontend; Render free Docker web service for API + worker with env vars.
6. Run `docker compose up` locally and analyze one small public repository.
7. Confirm no payment method is attached to any service.

---

## 13. Alternatives Considered

|Choice|Alternative|Why not primary|
|---|---|---|
|Express (ColdCase)|Fastify|ColdCase already uses Express; rewriting adds work without changing the result|
|React + Vite (ColdCase)|Next.js|ColdCase viewer already exists; no server-rendering need|
|Postgres via `pg` + SQL|Drizzle/Prisma|Only 5 tables; plain SQL is enough|
|In-process runner|pg-boss / BullMQ + Redis|One job at a time; avoids extra service and DB polling|
|Status polling|SSE / WebSockets|Simpler on sleeping free hosts; fewer moving parts|
|One OpenAI-compatible adapter|Per-provider SDKs|Free endpoints are OpenAI-compatible; one adapter covers Groq, Gemini, OpenRouter, Ollama|
|Own small map parser|Understand-Anything plugin|Not a library; heavy token use; wrong shape for a $0 solo MVP|
|Neon|Supabase Free|Pauses after inactivity; smaller storage; backup option only|
|Neon|Render free Postgres|Expires after 30 days|
|Cloudflare Pages / Vercel|Netlify|Both viable; lightweight static host [verify]|

---

## 14. Open Items

|#|Item|Resolve|
|---|---|---|
|1|Free model endpoint + model names for `.env.example`; measured tokens/latency|Phase 1 spike|
|2|GitHub OAuth scopes for sign-in + listing user's public repos|Phase 1 spike|
|3|Final default caps (repo size, files, hotspots, commits, calls)|After spike measurement|
|4|Evaluate 3–5 small public repos + 1 synthetic repo|Phase 1|
|5|Current terms for Cloudflare Pages/Vercel, GitHub Actions, Docker Desktop|Before building/deploy|
|6|OAuth/session helper package choice|Phase 2 ADR|
|7|Add MIT LICENSE to Trace Harbor and ColdCase|Phase 2|
