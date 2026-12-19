# Trace Harbor

> **Planning & Architecture Stage**  
> Trace Harbor is a planned developer understanding platform that connects a codebase's architecture with its verified history. The history half already exists as a separate project, [ColdCase](https://github.com/SidhCodez/ColdCase). Trace Harbor adds the architecture map, the dashboard, login, and storage, and joins both views per file. No product code for Trace Harbor itself is built yet.

Trace Harbor combines two things in one place:

1. **Map:** how the codebase is structured — files, imports, entry points, a dependency graph, and a short "start here" onboarding guide.
2. **Museum:** why important files look the way they do — hotspot files, case files, and receipts (a claim backed by a verbatim quote from a commit, PR, or issue).

The **File View** is the joined screen: a file's place in the architecture on one side, its verified history on the other. It reads saved results, so it makes no new AI calls.

Trace Harbor is a solo final-year college project built on free resources only ($0, no payment method on any service).

---

## Contents

- [What Already Exists (ColdCase)](#what-already-exists-coldcase)
- [MVP Scope](#mvp-scope)
- [3-Tier Architecture](#3-tier-architecture)
- [Core Workflows](#core-workflows)
- [Free Model Layer](#free-model-layer)
- [Trust Rules](#trust-rules)
- [Technology Stack](#technology-stack)
- [Free-Resources Constraint](#free-resources-constraint)
- [Security & Privacy](#security--privacy)
- [Project Plan](#project-plan)
- [Future Work](#future-work)
- [Acknowledgments](#acknowledgments)

---

## What Already Exists (ColdCase)

ColdCase is my own project and the history module of Trace Harbor. It is a TypeScript monorepo (~4,000 lines):

- **Core (`packages/core`):** Zod schemas, `quoteCheck`, confidence tiers, invariants.
- **Pipeline (`packages/pipeline`):** 14-step pipeline exposed as `runPipeline()`. Clones a public repo, ranks hotspot files, reads `git log`/`git blame`, links PRs and issues through the GitHub API, builds an evidence ledger, drafts claims with an LLM, runs deterministic quote checks, computes confidence, writes a repository summary, and saves a JSON snapshot.
- **Worker (`apps/worker`):** Express server with `POST /analyze`, `GET /job/:id`, `GET /snapshot/:owner/:repo`, in-memory jobs, rate limiting, and a daily job cap.
- **Web (`apps/web`):** React 18 + Vite + Tailwind viewer with landing, case, and file pages.
- **Eval (`eval/`):** small evaluation harness and results.

Trace Harbor reuses this code rather than rebuilding the history module.

### Known ColdCase Work Items

These gaps are fixed during the Trace Harbor build:

- Silent mock fallback: when AI keys are missing, the pipeline writes fake claims and a fake summary. It must fail clearly instead.
- Inferred (guessed) claims are accepted too easily and can appear trusted. They must be labeled as guesses and capped at LOW confidence.
- Hotspot contributor count bug (adds commit hashes instead of authors).
- The pipeline returns nothing and uses fixed clone/snapshot paths on disk. It must share one temporary clone and return the snapshot object.
- Hard-coded Groq + Gemini SDK calls and an outdated default Gemini model name. Replace with one configurable adapter.
- Tests cover only core helpers. Storage is SQLite/local files; jobs live in memory.
- No LICENSE file yet (plan: MIT).

---

## MVP Scope

**In scope (MVP):**

- GitHub sign-in with a GitHub OAuth App (required by the college). Public repositories only.
- Add a repository by pasting a public GitHub URL **or** choosing from the signed-in user's GitHub repositories.
- Asynchronous analysis job with simple status polling from the browser (no live streaming).
- **Map:** file tree, imports/dependency graph for JavaScript/TypeScript and Python only, entry points, short module summaries, and an onboarding guide.
- **History:** reuse ColdCase — hotspots, case files, verified receipts, confidence tiers, repository eras/key decisions.
- **File View:** joins stored map and history per file, with no new AI calls.
- One small evaluation harness and recorded results for the report.
- PostgreSQL storage, local Docker setup, and $0 total cost.

**Out of scope for the MVP (see [Future Work](#future-work)):** Understand-Anything integration, GitHub App/webhooks, private repos, BYOK settings, encrypted user keys, separate provider SDKs, queue services, live streaming, pause/resume, vector search/Q&A chat, PR review bot, teams/enterprise features, large repos.

---

## 3-Tier Architecture

```mermaid
flowchart LR
    DEV["Developer"] -->|Uses| UI
    GH["GitHub (OAuth, git, REST)"]

    subgraph FE["Frontend Tier — React + Vite (reuse ColdCase web)"]
        UI["Repo connect (OAuth or URL) · Job status · Architecture Map · Case Files · File View"]
    end

    subgraph BE["Backend Tier — Node.js + Express API + Worker (one process)"]
        API["REST API + GitHub OAuth + sessions"]
        W["Analysis job runner (one job at a time)"]
        ARCH["Architecture module (new): file tree, imports, entry points, guide"]
        HIST["History module: reuse ColdCase pipeline"]
        MS["Model adapter: one OpenAI-compatible connector"]
        API --> W
        W --> ARCH
        W --> HIST
        ARCH --> MS
        HIST --> MS
        MS --> LLM["Free model endpoint or local Ollama (env configured)"]
    end

    subgraph DB["Database Tier — PostgreSQL (Neon free or local Docker)"]
        PG[("users, sessions, analyses (JSONB map + history), ai_calls, github_cache")]
    end

    UI <-->|"REST JSON + polling"| API
    GH <-->|"OAuth, clone, GitHub API"| API
    API <--> PG
    W <--> PG
```

- **Frontend:** the existing ColdCase React 18 + Vite + Tailwind app, extended with repo connection, job status, an architecture graph (React Flow), and the File View.
- **Backend:** the existing ColdCase Express worker extended into the API tier. One process runs the API and the job runner.
- **Database:** PostgreSQL on Neon free or Postgres in Docker. One small schema stores the map and the ColdCase snapshot as JSONB.

---

## Core Workflows

### 1. Connect GitHub and add a repository

1. The user signs in with GitHub (OAuth App). The college requires a GitHub connection.
2. The user either:
   - pastes a public GitHub URL, or
   - picks one of their public repositories from the GitHub repo list.
3. The backend creates an analysis record, clones the repository into a temporary folder, and starts an analysis job.
4. The browser polls the job status every few seconds and shows the current step.
5. When the job finishes, the repository appears in the user's list. Reopening it never reruns analysis.

### 2. Analyze a repository

1. **Shared clone:** clone the repository once into a temporary folder (then delete it when the job ends).
2. **Facts (no AI):**
   - History side (ColdCase): hotspots, git history, blame, linked PRs/issues, evidence ledger.
   - Map side (new): file tree, imports for JS/TS and Python, entry points.
3. **AI text:** using the single model adapter:
   - ColdCase drafts claims per hotspot (with evidence IDs).
   - New map module writes short module summaries and one onboarding guide.
4. **Verify (no AI):** ColdCase's deterministic quote-check and invariants run on every claim. Unsupported claims are dropped; inferred claims stay labeled and capped at LOW.
5. **Save:** store the map JSON and the ColdCase snapshot JSON in PostgreSQL.
6. **Finish:** delete the temporary clone and mark the job completed.

### 3. Explore a file or module

1. The user opens the repository dashboard: architecture map, onboarding guide, hotspot list, case files.
2. Opening a case file shows receipts that link back to the real commit, PR, or issue.
3. Opening the **File View** for a file shows:
   - **Left (map):** module, imports (what it uses), dependents (what uses it), entry-point flag.
   - **Right (history):** ColdCase hotspot case, claims, receipts, and confidence. Files that are not hotspots show an honest "not analyzed for history" state.
4. Both sides are saved results. No model is called.

---

## Free Model Layer

- **One adapter:** a small OpenAI-compatible client over plain `fetch`.
- **Configuration via environment variables:** `LLM_BASE_URL`, `LLM_API_KEY`, and editable model names (for example `LLM_MODEL`, optional `LLM_MODEL_GUIDE`). Model names are never hard-coded because free model names change.
- **Works with free options:** Groq free tier, Gemini's OpenAI-compatible endpoint (Google AI Studio free key), OpenRouter free models, or local Ollama.
- **No fake fallback:** if AI is not configured or fails, the job keeps the map and raw history and clearly marks AI text as unavailable or failed.
- **Caps to stay inside free limits:** top 5–8 hotspots, read at most ~100–200 commits, cap evidence size, cap model calls per job (~20–30), reuse caches.
- **Demo safety:** keep saved results for 2–3 demo repositories so the viva never depends on quotas or network.

---

## Trust Rules

- **AI proposes, code verifies.** A "stated" claim is shown as trusted only if it includes a verbatim quote that exists in the cited evidence.
- **Guesses are labeled.** "Inferred" claims are marked as guesses and never rated higher than LOW confidence.
- **No evidence, no story.** If the evidence does not support a claim, say "no recorded reason found".
- Keep ColdCase's 8 invariants, confidence tiers, and quote-check verifier.

---

## Technology Stack

| Layer | Choice | Cost |
|---|---|---|
| Language | TypeScript | $0 |
| Frontend | React 18 + Vite + Tailwind CSS (reuse ColdCase), React Flow for the graph | $0 (MIT) |
| Backend | Node.js LTS + Express + Zod (reuse ColdCase worker) | $0 (MIT) |
| Auth | GitHub OAuth App + signed HTTP-only session cookie | $0 |
| Database | PostgreSQL on Neon Free (or local Postgres in Docker), plain SQL | $0 |
| History module | Reuse ColdCase (`packages/core`, `packages/pipeline`) | $0 |
| Map module | New small module: static parsing for JS/TS + Python, LLM summaries/guide | $0 |
| AI access | One OpenAI-compatible adapter; free endpoint or local Ollama | $0 |
| Tests | Vitest; Playwright optional | $0 |
| CI | GitHub Actions (public repo) | $0 |
| Local run | Docker + docker-compose | $0 |
| Demo hosting (optional) | Cloudflare Pages or Vercel (static Vite build), Render free web service (API), Neon free (DB) | $0 |

The full stack details and free-tier notes are in `Explanation/TECH STACK EXPLAINED.md`. Requirements live in `DOCS/PRD.md`, `DOCS/TRD.md`, `DOCS/SYSTEM_ARCHITECTURE.md`, and `DOCS/DATABASE_SCHEMA.md`.

---

## Free-Resources Constraint

This is a solo college final-year project with a **$0 budget**: no paid plans, no card on file, no trial that turns into paid. The design follows from that:

- Free model endpoints or local Ollama, with one configurable adapter.
- Small caps and caching so free daily quotas last.
- Pre-analyzed demo repositories for the viva.
- Local Docker as the main demo and self-host path.
- Optional free-tier hosting; free hosts can sleep, so the app uses status polling only while a job is active.

---

## Security & Privacy

- **GitHub OAuth:** minimum scopes; public repositories only in the MVP.
- **Sessions:** signed, HTTP-only, secure cookie; CSRF protection on writes.
- **Ownership:** every query filters by the signed-in user ID.
- **Sandboxed clones:** repositories are cloned into temporary folders, never executed, and deleted after the job. Size/time caps apply.
- **Model data:** code snippets go to the configured model provider (or local Ollama). Show a clear privacy notice; the demo uses only public repositories.
- **Prompt safety:** repository text is untrusted data inside delimiters; model output never triggers actions; schemas validate output; claims must cite real evidence IDs.
- **No keys in logs or browser:** the model key stays in server environment variables; never returned by the API.
- **Future:** BYOK support is specified in `Implentations/BYOK-SPEC.md` but deferred (see Future Work).

---

## Project Plan

Today: December 19, 2026. The time-limited coding credit ends January 11, 2027.

| Phase | Dates | Output |
|---|---|---|
| 0–1. Slim docs + technical spike | Dec 20 – Dec 31, 2026 | Updated docs; one-day spike: clone a small repo once, build map facts, run ColdCase pipeline with one free model, measure tokens and time |
| 2. MVP vertical slice (credit window) | Jan 1 – Jan 11, 2027 | GitHub sign-in, add repo (URL or picker), job status polling, architecture map, case files, File View, Postgres persistence |
| 3. Stabilize, test, evaluate | Jan 12 – Feb 15, 2027 | Tests, fixes, evaluation results, UX polish, optional free-tier deploy |
| 4. Harden, report, demo | Feb 16 – Mar 15, 2027 | Hardening, final report, demo script with saved results, documented limitations |

---

## Future Work

Designed or noted, but not built in the MVP:

- Understand-Anything-style deep knowledge graph features (we build only the small map ourselves; the upstream Understand-Anything plugin is not a dependency).
- GitHub App with `push` webhooks and incremental updates.
- Private repositories with clear privacy notice.
- Bring-your-own-key (BYOK) settings, encrypted credential storage, session-only keys. Spec: `Implentations/BYOK-SPEC.md` (deferred).
- Live streaming (SSE) and pause/resume of jobs.
- Vector search and "Ask about this repository" chat.
- Impact check for a list of changed files.
- Shareable read-only links, export to Markdown/PDF.
- Multi-tenant hardening, teams, RBAC, audit logging, autoscaling.

---

## Acknowledgments

- **ColdCase** — my own earlier project, reused here as the history/evidence module.
- **Understand-Anything** (MIT) — inspiration for the architecture map, guided onboarding, and graph view. Trace Harbor does not use its plugin or code.
