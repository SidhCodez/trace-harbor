# Tech Stack: Trace Harbor (100% Free)

|||
|---|---|
|**Version**|0.1 (draft, planning stage)|
|**Date**|December 19, 2026|
|**Owner**|Siddiq (solo developer, final-year project)|
|**Related**|`PRD.md`, `TRD.md`, `BYOK_SPEC.md`|
|**Budget rule**|**$0. No paid plan, no trial that converts to paid, and no payment method added to any service.**|

> **How to trust this document.**
> 
> - Items marked **[checked Dec 2026]** were checked against the provider's own documentation or a recent source while writing this.
> - Items marked **[verify]** come from general knowledge and must be confirmed on the official site before you depend on them (free tiers change often).
> - Free tiers shrink or change without much warning. Every hosting choice here has a fallback, and the whole system can run locally with Docker (section 12).

---

## 1. The Free-Only Rules

1. **Never add a credit card or payment method** to any service. If a platform demands a card, it is not on the list.
2. **Prefer open-source tools** (MIT, Apache-2.0, BSD, PostgreSQL license). They cannot start charging you.
3. **Prefer platforms that stop or sleep when limits are hit**, not ones that bill overages.
4. **Everything must be reproducible locally** with `docker compose`, so a free tier disappearing never kills the project.
5. **Model usage is the user's own key** (BYOK) or local Ollama, so the project never pays for AI.
6. **Check each license** before adding a dependency (record it in `DECISIONS.md`).

## 2. Stack at a Glance

|Layer|Choice|License / Plan|Cost|
|---|---|---|---|
|Language|TypeScript (everywhere)|Apache-2.0|$0|
|Frontend framework|Next.js (React, App Router)|MIT|$0|
|Styling and UI|Tailwind CSS + shadcn/ui|MIT|$0|
|Graph visualization|React Flow (xyflow)|MIT|$0|
|Backend runtime|Node.js (current Active LTS) [verify version]|MIT-style|$0|
|Backend framework|Fastify|MIT|$0|
|Validation|Zod|MIT|$0|
|Database|PostgreSQL via **Neon Free plan**|PostgreSQL license; free plan|$0|
|DB access and migrations|Drizzle ORM + drizzle-kit|Apache-2.0|$0|
|Job queue|pg-boss (queue stored in Postgres)|MIT|$0|
|Realtime progress|Server-Sent Events|built in|$0|
|Auth|GitHub OAuth App|free|$0|
|Git and GitHub access|`git` CLI + Octokit|GPL-2.0 (git, used as a tool) / MIT|$0|
|Code analysis|Tree-sitter and/or the upstream modules' own parsers|MIT|$0|
|Model access|Plain HTTP adapters; user key (Gemini, Groq, OpenRouter, OpenAI-compatible) or local Ollama|MIT (Ollama)|$0 for you|
|Encryption|Node.js built-in `crypto` (AES-256-GCM)|built in|$0|
|Frontend hosting|Vercel Hobby (or Cloudflare Pages)|free plan [verify terms]|$0|
|Backend hosting|Render free web service (API + worker in one service)|free plan [checked Dec 2026]|$0|
|Heavy-job fallback|GitHub Actions (public repository) or local Docker worker|free for public repositories [verify]|$0|
|CI/CD|GitHub Actions|free for public repositories [verify]|$0|
|Testing|Vitest, Playwright|MIT / Apache-2.0|$0|
|Code quality|ESLint, Prettier, TypeScript strict mode|MIT|$0|
|Security scanning|Dependabot, CodeQL (public repos), gitleaks|free / MIT [verify]|$0|
|Logging|pino|MIT|$0|
|Documentation|Markdown in repo, Mermaid, alchemydocs, GitHub Pages|free|$0|
|Local and self-hosting|Docker + docker-compose|Docker Engine Apache-2.0|$0|
|AI coding tools|Codex (existing credit), Antigravity, OpenCode|credit / free tools|$0 more|

---

## 3. Frontend (Tier 1)

|Part|Choice|Why|
|---|---|---|
|Framework|**Next.js with React and TypeScript**|You already know it; free hosting is easy|
|Rendering style|Mostly client-rendered dashboard pages that call the API; light server rendering for public pages|The real logic lives in the separate backend tier|
|Styling|**Tailwind CSS**|Fast, no cost, consistent|
|Components|**shadcn/ui** (copied into your repo, built on open-source primitives)|No runtime dependency or fee; accessible components|
|Graph view|**React Flow (xyflow)** for the module and dependency graph; fallback Cytoscape.js (MIT)|Interactive, pan and zoom, easy custom nodes|
|Data fetching|**TanStack Query**|Caching, retries, loading states|
|Live progress|Browser `EventSource` (SSE) plus a **30-second polling fallback**|Simple, one-way, works on free hosts|
|Forms|React Hook Form + Zod|Same validation library as the backend|
|Markdown display|`react-markdown`|Shows the onboarding guide|
|Icons|`lucide-react`|MIT|
|Code display|A small syntax highlighter (for example Shiki)|MIT|

Rules:

- The frontend **never holds provider keys after submit** (see `BYOK_SPEC.md`).
- No browser storage for secrets.
- Shared types between frontend and backend live in one `packages/shared` folder (Zod schemas), so the API contract cannot drift.

## 4. Backend (Tier 2)

|Part|Choice|Why|
|---|---|---|
|Runtime|**Node.js, current Active LTS** [verify at nodejs.org]|Same language as frontend|
|Web framework|**Fastify** (alternative: Express)|Fast, typed, plugin system, schema validation|
|Validation|**Zod** on every request and every model output|One tool for input and AI-output checks|
|API style|REST + JSON, plus one SSE endpoint for job progress|Simple to document and test|
|Config|Environment variables; `.env.example` committed with empty values|Required for self-hosting and security|
|Logging|**pino** with a redaction list (keys, tokens, authorization headers)|Fast; redaction is built in|
|Rate limiting|`@fastify/rate-limit` (in-memory for the MVP)|Free; enough for one instance|
|Sessions|Signed, HTTP-only, secure cookies (`@fastify/cookie` and `@fastify/secure-session`, or equivalent) [verify packages]|No paid auth service|
|Security headers|`@fastify/helmet`, CORS locked to the frontend origin|Standard hardening|
|HTTP client|Native `fetch`|No extra dependency|
|Encryption|Node `crypto`, AES-256-GCM|Never write your own crypto|

### 4.1 Module layout (monorepo)

```
trace-harbor/
  apps/
    web/            # Next.js frontend
    api/            # Fastify API + worker entrypoints
  packages/
    shared/         # Zod schemas, types, error codes
    model-service/  # Shared Model Service + provider adapters
    modules/        # adapters wrapping the two analysis modules
    prompts/        # versioned prompts and schemas
  docs/             # PRD, TRD, specs, ADRs, DECISIONS.md
  docker-compose.yml
```

Use **pnpm workspaces** (MIT) or npm workspaces for the monorepo.

### 4.2 Analysis runtime note

The two upstream modules (Understand-Anything and ColdCase) may not be Node.js programs _(verify in Phase 1)_. If either needs Python or another runtime:

- Install that runtime inside the **same worker Docker image**.
- Call the module as a **subprocess or tiny internal CLI** with JSON in and JSON out through an adapter.
- Do **not** add a separate paid or always-on service for it.

## 5. Job Queue and Workers

|Part|Choice|Why|
|---|---|---|
|Queue|**pg-boss** (job queue stored in PostgreSQL)|Needs no Redis, no extra service, no extra cost; keeps the app 3-tier|
|Alternative|A simple hand-written `jobs` table with `SELECT ... FOR UPDATE SKIP LOCKED`|Zero dependencies; fine for one worker|
|Worker placement|**Same process as the API** on the free host (a second entrypoint in the same container)|Free hosts give you one free service, not two|
|Concurrency|1 to 2 jobs at once|Free hosting has little CPU and memory|
|Checkpointing|Save step progress after every step|Free hosts can restart or sleep your service at any time|
|Recovery|On startup, find `running` jobs with no heartbeat and mark them resumable|Free hosting is not reliable|

**Important free-tier interaction (database compute time).** Neon scales compute to zero after 5 minutes without activity **[checked Dec 2026]** and gives 100 compute-hours per project per month **[checked Dec 2026]**. A worker that polls the database every second would keep it awake and burn that allowance. So:

- Set the queue polling interval to something long (for example 15 to 30 seconds), and
- stop polling when no job has been created or activity seen for a while; the API wakes the worker directly when it enqueues a job.
- Keep the health-check endpoint free of database calls.

## 6. Database (Tier 3)

|Part|Choice|Why|
|---|---|---|
|Database|**PostgreSQL on Neon Free plan**|Free plan has no time limit; per project: 1 GB storage and 100 compute-hours per month; compute sleeps after 5 minutes idle; no card needed **[checked Dec 2026]**|
|Why not Render's free Postgres|It **expires 30 days after creation**, so it is unsuitable **[checked Dec 2026]**||
|Why not Supabase free|Free projects can pause after inactivity and have a smaller storage allowance; usable as a backup option **[checked Dec 2026, from comparison source]**||
|Access layer|**Drizzle ORM** with SQL migrations committed to the repo|Typed queries, readable migrations|
|Local development|Postgres in Docker (`postgres` image, PostgreSQL license)|Free and identical to production|
|Backups|A weekly `pg_dump` script run locally or by a scheduled GitHub Action to a private artifact|Free tiers may not include backups|
|Large blobs|Store graphs and case files as `jsonb` in Postgres; keep each analysis small|1 GB cap is enough for small repositories with retention limits|

Storage discipline (because 1 GB is a hard cap on the free plan; when exceeded, writes fail rather than billing you **[checked Dec 2026]**):

- Store **facts and verified results**, not raw repository copies.
- Delete clones after each job; store at most the file tree, graph, hotspot data and evidence text excerpts.
- Add per-user analysis limits (for example, 10 stored repositories) and a delete button.
- Show a storage meter in an admin page.

## 7. Authentication and GitHub Integration

|Part|Choice|Notes|
|---|---|---|
|Sign-in|**GitHub OAuth App** (free to create)|Request minimal scopes; public data only in the MVP|
|OAuth library|A small, maintained OAuth library such as **Arctic** or Passport's GitHub strategy [verify package and license]|Do not hand-roll the OAuth flow|
|Sessions|Signed HTTP-only cookies; short lifetime; CSRF token on write routes||
|GitHub data|**Octokit** (`@octokit/rest`, MIT) with conditional requests (ETag)|Cached in PostgreSQL to save rate limit|
|Clone|`git` CLI (installed in the Docker image) with `--filter=blob:none`-style partial clones or depth limits where useful|Saves memory and time|
|Later (stretch)|GitHub App with webhooks for `push` events|Free to create; not needed for the MVP|

## 8. Analysis and Ingestion Tools

|Need|Choice|Notes|
|---|---|---|
|Git history and blame|`git log`, `git blame` via CLI, parsed in Node|No library cost; most reliable|
|Language parsing|**Tree-sitter** (MIT) for imports and entry points, if the upstream module does not provide them|Covers many languages|
|JS and TS dependency checking (optional helper)|`dependency-cruiser` or `madge` (MIT)|Useful as a quick ground-truth cross-check in tests|
|File filtering|Own ignore list plus `ignore` package (MIT)|Skips `node_modules`, build output, binaries, lock files|
|Secret redaction before prompts|Own regex rule list, with patterns informed by **gitleaks** rules (MIT)|Counts matches without logging values|
|Token counting|Rough character-based estimate by default; optional tokenizer library when a provider offers one [verify]|Avoid paid token-count APIs|
|Text cleanup|Plain code (normalize encoding, trim noise)|No library needed|
|Hotspot scoring|Plain code over `git log` data|Deterministic and testable|

## 9. AI Layer (all free for the project)

|Part|Choice|Notes|
|---|---|---|
|Shared Model Service|Own TypeScript package with a `ProviderAdapter` interface|Defined in `BYOK_SPEC.md`|
|Provider calls|Native `fetch` to each provider's HTTP API; one **OpenAI-compatible** adapter covers many providers; separate small adapter for Gemini if needed|No paid SDK|
|Supported providers|Google AI Studio (Gemini), Groq, OpenRouter (free models), any OpenAI-compatible URL, **Ollama**|Users pay nothing if they choose free tiers or local models|
|Local model option|**Ollama** (MIT) with a small instruction-tuned code-capable model|For privacy demos and offline fallback; slower, weaker output|
|Structured output|Provider JSON mode when available; always validate with **Zod**|Retry once on invalid output|
|Prompts|Versioned Markdown plus JSON schema files in `packages/prompts`|Defined in `TRD.md`|
|Evaluation harness|A TypeScript CLI script that runs the fixed repository set and writes a results table|No paid eval platform|
|Free-tier awareness|Concurrency limits, backoff with jitter, pause and resume|Defined in `TRD.md`|

For your **own** testing, use the free tiers (Gemini via AI Studio, Groq, OpenRouter free models) and local Ollama. Check current limits in each provider console, because they change often (see `TRD.md` section 5).

## 10. Testing and Quality

|Need|Tool|Notes|
|---|---|---|
|Unit and integration tests|**Vitest** (MIT)|Fast, TypeScript-first|
|API tests|Vitest with Fastify's built-in `inject()`|No server needed|
|Database tests|Postgres in Docker (service container in CI)|Real DB, not mocks|
|Mock model provider|Local mock HTTP server (for example **MSW**, MIT) or a tiny Fastify stub|No real keys in tests|
|End-to-end tests|**Playwright** (Apache-2.0)|Login flow mocked; test paused-job and File View screens|
|Linting and formatting|ESLint, Prettier, `tsc --strict`|Run in CI|
|Dependency safety|`npm audit` / `pnpm audit`, Dependabot|Free|
|Static security scan|CodeQL on public repositories [verify], plus gitleaks in CI|Free for public repos|
|Test coverage|Vitest coverage (v8)|Report in CI|
|Evaluation of AI output|Custom harness plus manual audit sheets (Markdown or CSV)|See `EVALUATION.md`|

## 11. CI/CD, Hosting and Operations

### 11.1 Source control and CI

- **GitHub public repository** (free), consistent with the open-source plan.
- **GitHub Actions** for lint, type check, tests, builds, and security scans. Standard runners are free for public repositories **[verify current terms]**. Do not use paid runners or paid add-ons.
- Branch protection: pull requests with passing checks, even though you are solo (builds good habits and gives you proof of process).

### 11.2 Hosting plan

|Piece|Primary choice|Free-tier facts you must design for|
|---|---|---|
|**Frontend**|**Vercel Hobby** (or Cloudflare Pages as an alternative)|Hobby is intended for personal, non-commercial use [verify current terms]. Use the generated `*.vercel.app` address|
|**API + worker**|**Render free web service** (one Docker service)|Spins down after 15 minutes without traffic and takes about a minute to wake; 750 free instance hours per month; ephemeral filesystem (files lost on restart); may restart at any time; about 512 MB RAM and limited CPU [verify]; no card needed **[checked Dec 2026]**|
|**Database**|**Neon Free**|See section 6|
|**Domain**|Free subdomains (`*.vercel.app`, `*.onrender.com`)|No domain purchase|

**What the Render free limits mean for your design:**

- **Cold start:** the first request after idle may take about a minute. Show "waking up the server" in the UI. Before the viva, open the app 5 minutes early.
- **Sleeping kills background work.** A running job with no incoming traffic for 15 minutes can be stopped. Mitigation: while a job is active, the browser sends a small status request every 30 seconds (this doubles as the polling fallback). Jobs are checkpointed and **resumable**, so a restart only costs a few steps.
- **Ephemeral disk:** clones must be small and temporary (they are anyway). Nothing important is stored on local disk; everything important goes to Neon.
- **Low memory and CPU:** keep repository caps small; process files in streams; limit concurrency to 1 or 2 jobs.
- **Do not use Render's free Postgres** (it expires after 30 days).

### 11.3 Where heavy analysis can run if the free web service is too small

Decide **after the Phase 1 spike**, by measuring memory and time on a test repository.

|Plan|When to choose it|How it works|Free?|
|---|---|---|---|
|**Plan A: Render free service runs API + worker**|The spike shows analysis fits in the memory and time limits|Default|Yes|
|**Plan B: GitHub Actions as the job runner**|Analysis needs more memory or time than Render allows|The API triggers a workflow on a **public** repository; the runner fetches the job and a short-lived, one-time token from the API, runs analysis, and posts results back. **Never pass provider keys as workflow inputs or in logs**; the runner must request the decrypted key from the API with the one-time token and keep it only in memory [design in an ADR]|Yes for public repositories [verify limits]|
|**Plan C: Local Docker worker**|Demo day, or if free hosts disappear|`docker compose up` runs the entire stack on your laptop; optionally expose it with a free tunnel service for a live demo [verify]|Yes|

Hosts that I **excluded** because they need a payment method or are paid for this use **[verify each; reported in a recent hosting comparison and in other sources]**: Google Cloud Run, Fly.io, Oracle Cloud (card required for verification), Koyeb (card verification reported), Hugging Face Docker Spaces (reported as paid since July 2026), Railway after its trial. If one of these changes to card-free, you can reconsider it.

### 11.4 Observability (free)

- Logs: `pino` JSON to stdout; read in the host's dashboard.
- Uptime check: a free external monitor [verify service and limits] hitting a lightweight `/health` route that does **not** touch the database. Use sparingly, since frequent pings use up your Render free hours and can keep services awake.
- Error tracking: optional; only if a free plan is available at the time [verify], otherwise rely on logs.
- Metrics: store job-level usage (calls, tokens, latency) in your own table; show it on an admin page.
- Neon usage: check the dashboard monthly for compute hours and storage.

### 11.5 Backups and data safety

- Weekly `pg_dump` through a scheduled GitHub Action (encrypted artifact in a private repository) or manually from your machine.
- Keep `docker-compose` seed data so you can rebuild the demo from scratch.
- Pre-analyze demo repositories and export their results as JSON files kept in the repository.

## 12. Local Development and Self-Hosting

|Part|Choice|
|---|---|
|Containers|**Docker** and **docker-compose** (Docker Desktop is free for personal and educational use [verify current terms]; the Docker Engine on Linux is free)|
|Compose services|`web`, `api` (with worker), `postgres`, and optional `ollama`|
|One-command start|`docker compose up`|
|Config|`.env.example` with empty values; `CREDENTIAL_ENCRYPTION_KEY` generated by a documented command|
|Local model|`ollama` container or host install, with `ALLOW_LOCAL_PROVIDERS=true`|
|Editor|VS Code (free) with the ESLint and Prettier extensions|
|Runtime manager|`nvm` or `fnm` (MIT)|
|Package manager|pnpm (MIT)|

Your laptop's hardware limits what local models can do; use small models and expect weaker results than hosted ones.

## 13. Documentation and Project Tools

|Need|Tool|Notes|
|---|---|---|
|Documentation source|Markdown files in `docs/` in the repository|Version controlled; agents can read them|
|Diagrams|**Mermaid** in Markdown (MIT); draw.io or Excalidraw (free, open source) for sketches|GitHub renders Mermaid|
|Document generation|Your **alchemydocs** app and its prompts|Already free|
|Docs site (optional)|**GitHub Pages** (free for public repositories [verify]) with a static generator such as Docusaurus or VitePress (MIT)|Nice proof for examiners|
|Decision log|`docs/DECISIONS.md`|Cheap proof of process|
|Task tracking|GitHub Issues and a free GitHub Project board|Free|
|UI sketches|Figma free plan [verify] or Excalidraw|Wireframes only|
|Screenshots and demo video|OBS Studio (GPL-2.0, free)|For the report|
|Reference management for the report|Zotero (AGPL, free) [verify]|Optional|

## 14. AI Coding and Agent Tools

|Tool|Role|Cost|
|---|---|---|
|**Codex**|Heavy build work before the credit expires on January 11, 2027|Existing credit; do not top up|
|**Antigravity**, **OpenCode** and similar|Tests, deployment scripts, docs, bug fixes after the credit ends|Free tiers or your own free provider keys; check each tool's current free limits [verify]|
|Your free model keys (Gemini, Groq, OpenRouter)|Can power open-source agent tools such as OpenCode|$0, subject to quotas|
|`AGENTS.md` and task specs|Keep every agent on the same rules|Free|

Rule for the credit: **only spend Codex on implementation from finished specs.** Use free tools for research, reviews, documentation drafts and later testing.

## 15. Free-Tier Limits Summary (design constraints)

|Service|Limit that matters|Design response|
|---|---|---|
|Render free web service|Sleeps after 15 min idle (about 1 min wake); 750 instance hours per month; ephemeral disk; may restart anytime; small memory|Resumable jobs; polling while active; small caps; data in Neon|
|Neon Free|1 GB storage per project; 100 compute-hours per month per project; compute sleeps after 5 min idle; storage over the cap makes writes fail|Retention limits; long queue polling interval; health check without DB|
|Vercel Hobby|Personal and non-commercial use; function time and bandwidth limits [verify]|Keep the frontend light; API lives elsewhere|
|GitHub (public repo)|API rate limits; Actions free for public repositories [verify]|Authenticated, cached, conditional requests|
|Model providers (user keys)|Per-user quotas|Pause and resume; BYOK|
|Codex credit|Expires January 11, 2027|Specs first; build the vertical slice early|

## 16. What Could Make You Pay (and how to avoid it)

|Trap|Avoidance|
|---|---|
|A free trial that converts to paid|Do not start trials; no card on file anywhere|
|Cloud platforms with free quotas but billing enabled|Skip the ones that require a card|
|Exceeding storage or compute|Prefer platforms that block rather than bill; Neon's free plan does not bill overages **[checked Dec 2026]**; keep retention limits|
|Paid add-ons suggested in dashboards|Ignore upgrade prompts; review the billing page of every service once|
|Domain purchase|Use free subdomains; if you want a domain, check whether your **GitHub Student Developer Pack** offers one free [verify eligibility and current offers]|
|Model API charges|Use free tiers or local models only; set provider-side spending limits where offered; never paste a paid key into a shared environment|
|Third-party tools with free "for now" plans|Prefer open-source tools you can self-host|

## 17. Alternatives Considered

|Choice|Alternative|Why not primary|
|---|---|---|
|Fastify|Express|Fine too; Fastify has built-in schema support and speed|
|pg-boss|BullMQ with Redis|Needs Redis; free Redis options are small or time-limited, and add a fourth service|
|Neon|Supabase Free|Smaller storage and pauses after inactivity; still a good backup option|
|Neon|Render free Postgres|Expires after 30 days|
|Render|Cloud Run, Fly.io, Oracle|Need a payment method|
|Render|Hugging Face Docker Spaces|Reported paid since mid-2026|
|Drizzle|Prisma|Prisma is also free; Drizzle is lighter for a small free host|
|Vercel|Cloudflare Pages, Netlify|Both viable; Vercel matches your experience|
|SSE|WebSockets|More moving parts on a sleeping free host|

## 18. Decisions to Record in `DECISIONS.md` (ADRs)

1. Language and monorepo layout (TypeScript, pnpm workspaces).
2. Queue: pg-boss vs hand-written table.
3. Hosting Plan A, B or C, after the Phase 1 measurement.
4. How the upstream modules are executed (library vs subprocess) after checking their language and licenses.
5. OAuth library choice and session approach.
6. Frontend hosting: Vercel vs Cloudflare Pages.
7. Backup approach.
8. Project license, after checking upstream licenses.

## 19. Setup Checklist (all free, no card)

1. Create a **public GitHub repository** and enable Dependabot alerts.
2. Create a **GitHub OAuth App** (for sign-in).
3. Create a **Neon** project (Free plan); save the connection string in your local `.env` only.
4. Create a **Vercel** project connected to the repository (frontend).
5. Create a **Render** web service from the Docker file (API + worker), free instance type; add environment variables in the dashboard.
6. Generate `CREDENTIAL_ENCRYPTION_KEY` locally (32 random bytes, base64) and add it to Render's environment settings.
7. Install **Docker**, Node.js (LTS), pnpm, and Ollama locally.
8. Add free provider keys (for example from AI Studio and Groq) to your **local** `.env` for testing only.
9. Add GitHub Actions workflows for lint, test, and security scan.
10. Read the billing page of each service and confirm **no payment method is attached**.

## 20. Open Items

|#|Item|Resolve|
|---|---|---|
|1|Language and runtime of the two upstream modules|Phase 1 spike|
|2|Real memory and time use of analysis on a small repository (decides Plan A, B or C)|Phase 1 spike|
|3|Current terms for Vercel Hobby, GitHub Actions on public repositories, Docker Desktop, GitHub Student Pack|Before building|
|4|Exact package choices for OAuth, sessions and rate limiting|Phase 2 ADR|
|5|Current free limits of the model providers you will test with|Before the first evaluation run|
|6|Whether Render's free tier limits (memory, CPU, bandwidth) have changed again|Before deployment|

_Sources used for the checked items: Render's free-tier documentation, Neon's free-plan FAQ and pricing pages (updated November and December 2026), and a recent hosting comparison. Hosting comparison blogs may be written by competing vendors, so confirm any "excluded host" claim yourself before relying on it._