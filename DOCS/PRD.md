# Product Requirements Document: Trace Harbor

|||
|---|---|
|**Version**|0.2 (planning stage; simplified MVP)|
|**Date**|December 19, 2026|
|**Product owner**|Siddiq (solo developer, final-year college project)|
|**Status**|Planning. ColdCase (my own project) exists as the history module; Trace Harbor's map, login, storage, and File View are not built yet.|
|**Related documents**|`README.md`, `TRD.md`, `SYSTEM_ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `Explanation/TECH STACK EXPLAINED.md`, `Implentations/BYOK-SPEC.md` (deferred)|

> Numbers marked _proposed_ are starting values to be replaced by measurements from the Phase 1 spike. Items marked _verify_ must be checked before use.

---

## 1. Product Name

**Trace Harbor**

## 2. One-Line Description

An open-source web platform that shows developers how a codebase is structured and why its most important files look the way they do, backed by verifiable evidence from the repository's history.

## 3. Problem Statement

Developers joining an unfamiliar repository face two gaps:

1. **Structural blindness.** Reading files one by one does not show module boundaries, dependencies, entry points, or what else a change affects.
2. **Historical amnesia.** `git blame` shows who last touched a line, not why a workaround exists, which bug caused it, or what regression a cleanup might bring back.

AI summaries sound confident but can invent reasons. Trace Harbor pairs a structure map with history claims that are checked against real evidence, and joins them in one File View.

## 4. Target Users

| Persona | Description | Need |
|---|---|---|
| **New contributor (primary)** | Developer or student joining an unfamiliar small/medium public repository | Understand layout and risky files quickly |
| **Maintainer** | Owns a small open-source repo | Faster contributor onboarding and a record of past decisions |
| **Reviewer / returning developer** | Revisits a codebase or judges a change to an unfamiliar file | See what depends on a file and what past problems shaped it |

Not targeted in the MVP: large enterprises, monorepos, private repositories, teams needing SSO/audit logs.

## 5. Proposed Solution

Trace Harbor combines two modules behind one 3-tier web application (React frontend, Node/Express backend, PostgreSQL database) and requires GitHub sign-in:

1. **Architecture map (new, small module):** file tree, imports/dependency graph for JavaScript/TypeScript and Python, entry points, short module summaries, and a plain-language onboarding guide.
2. **Historical evidence (reuse ColdCase):** finds hotspot files, collects commits, blame, pull requests and issues, has a model draft claims with evidence IDs, and verifies each "stated" claim with a deterministic verbatim quote check. Unsupported claims are dropped. Inferred claims are labeled as guesses and capped at LOW confidence.
3. **File View (new, main selling point):** selecting a file shows its architectural position (what it depends on, what depends on it) beside its verified history. It reads saved results and makes no new model calls.

The history module already exists as [ColdCase](https://github.com/SidhCodez/ColdCase) (TypeScript monorepo: core schemas/verifier, pipeline, Express worker, React viewer, eval). Trace Harbor extends it instead of rebuilding it.

Supporting decisions:

- **GitHub sign-in is required** (college requirement). Users add a repository by pasting a public GitHub URL or picking one of their public repositories.
- **Public repositories only in the MVP.** No GitHub App, no webhooks, no incremental updates.
- **Free-only.** One OpenAI-compatible model adapter configured by environment variables (free endpoint or local Ollama). No paid services, no card.
- **Simple jobs.** One job at a time; the browser polls job status. No live streaming, queue service, or pause/resume in the MVP.
- **No Understand-Anything plugin dependency.** We use only the idea of a map + guide and build a small version ourselves.

## 6. Goals

### Product goals

- PG1. Help a newcomer understand a small repository's layout and key risks.
- PG2. Make every historical explanation checkable, with a link to its evidence.
- PG3. Cost $0: free model endpoints or local Ollama, free-tier hosting, local Docker path.
- PG4. Be easy to self-host.

### Project goals (final-year project)

- PJ1. Deliver a working vertical slice: GitHub sign-in, repository in, map and case files out, File View visible in the dashboard.
- PJ2. Follow a documented software lifecycle (research, docs, build, test, deploy, evaluation).
- PJ3. Produce measured evaluation results (verification pass rate, token usage, latency) for the report.
- PJ4. Finish the main build while the coding credit is available (expires January 11, 2027).

## 7. User Stories

**GitHub and repositories**

- US1. As a student, I want to sign in with GitHub, so I can use the app with my GitHub account (college requirement).
- US2. As a user, I want to paste a public repository URL or pick one of my GitHub repositories, so adding a repo is quick.
- US3. As a user, I want to see the analysis status while it runs, so I know it is working.

**Structure and guide**

- US4. As a new contributor, I want an architecture map (files, imports, entry points, module summaries), so I know how the code is organized.
- US5. As a new contributor, I want a short onboarding guide telling me where to start.

**History and evidence**

- US6. As a developer, I want a list of hotspot files, so I know which files are risky or frequently changed.
- US7. As a developer, I want a case file explaining why a hotspot looks the way it does, with links to real commits, PRs, or issues.
- US8. As a skeptical user, I want guessed claims clearly labeled and unsupported claims dropped, so I am not misled.

**Combined view**

- US9. As a reviewer, I want one page per file showing structure and history side by side.

**Account and data**

- US10. As a user, I want to see only my own analyses and delete them.

## 8. Functional Requirements

### 8.1 Account and repository intake

- FR1. Users sign in with GitHub OAuth (free OAuth App). Sessions use a signed, HTTP-only, secure cookie.
- FR2. Users can add a **public** repository by pasting a GitHub URL or choosing from their GitHub repositories.
- FR3. The backend validates the URL, checks repository size caps before cloning, and returns a clear error if over a cap.
- FR4. Clones happen in a temporary folder that is shared by both modules and deleted after the job.

### 8.2 Jobs

- FR5. Analysis runs as an asynchronous job; the API returns a job id immediately.
- FR6. Job states: `queued`, `running`, `completed`, `failed`. Progress is reported as a current step.
- FR7. The browser polls job status every few seconds while a job is active.
- FR8. Results are stored. Reopening a repository never reruns analysis unless the user asks.
- FR9. Size/time caps and a per-user daily job limit apply.

### 8.3 Architecture map module (new)

- FR10. Produce a file tree, a module/dependency graph, and a list of entry points.
- FR11. Structural facts (imports, entry points) come from **code analysis, not the model**. Supported languages for the MVP: JavaScript/TypeScript and Python.
- FR12. The model writes short module summaries and one onboarding guide on top of those facts.
- FR13. If the model is unavailable, the map and facts are still shown; summaries/guide are marked unavailable or failed.

### 8.4 Historical evidence module (reuse ColdCase)

- FR14. Identify hotspot files by history signals, limited to a configurable maximum (proposed 5–8).
- FR15. For each hotspot, collect commits, blame data, and linked pull requests/issues (when available through the GitHub API).
- FR16. The model drafts claims, each citing specific evidence IDs.
- FR17. A deterministic verifier checks every "stated" claim: cited evidence exists and the claim's quote appears verbatim in it. Only passing claims are shown as verified receipts.
- FR18. "Inferred" claims are clearly marked as guesses and capped at LOW confidence.
- FR19. Claims that fail verification are discarded; failures are counted for evaluation.
- FR20. Each receipt links to its source (commit, PR, or issue URL).

### 8.5 Dashboard

- FR21. Repository list with job status.
- FR22. Architecture page: interactive dependency graph plus onboarding guide and module summaries.
- FR23. Hotspot list and case file pages with receipts.
- FR24. **File View:** dependencies and dependents beside verified history for the selected file; non-hotspot files show an honest "not analyzed for history" state.

### 8.6 AI requirements

- AI1. One **Model adapter** (OpenAI-compatible over plain `fetch`) is the only code that talks to model providers. Both modules use it.
- AI2. Configured by environment variables: `LLM_BASE_URL`, `LLM_API_KEY`, and editable model names. Never hard-coded (free model names change).
- AI3. Works with free options: Groq free tier, Gemini's OpenAI-compatible endpoint, OpenRouter free models, or local Ollama.
- AI4. If no model is configured or a call fails, the app shows a clear message and never writes fake claims or summaries.
- AI5. Prompts live in the repository as named files; stored outputs record model and prompt version.
- AI6. Evidence is trimmed to a token/character budget. Caps: top 5–8 hotspots, ~100–200 commits per hotspot, max evidence chars per claim, max model calls per job (~20–30). Hitting a cap gives partial results with a visible notice.
- AI7. Structured JSON output is validated with Zod; invalid output is retried once, then the step is marked failed.
- AI8. Repository text is untrusted input in prompts (delimited). Model output never triggers actions. No keys in prompts.
- AI9. Temperature is low (0.1–0.2) for claim drafting.
- AI10. Usage per job (calls, input/output tokens, retries, latency) is recorded without storing prompts or keys.

## 9. Non-Functional Requirements

| Area | Requirement |
|---|---|
| Security | HTTPS only (except local dev); sessions signed/HTTP-only; per-user ownership checks; temporary sandboxed clones; no repository code execution; input validation; SSRF-safe URL handling for repo URLs |
| Privacy | Clear notice that code snippets go to the configured model provider; local Ollama option; public repositories only in MVP; delete analysis anytime |
| Performance | Stored-result pages and File View load in under 1.5 s (no model calls); background jobs never block the API |
| Reliability | Clear error states; partial results saved; one job at a time; running jobs marked failed on unexpected restart |
| Cost | $0: free model endpoints/Ollama, free hosting tiers, local Docker path; no card anywhere |
| Portability | `docker compose up` runs web, API/worker, Postgres, optional Ollama |
| Maintainability | Model adapter, prompts, verifier, and modules are separate pieces; ColdCase code reused |
| Observability | Structured logs; per-job and per-call metrics (calls, tokens, latency, errors) |
| Accessibility | Responsive, keyboard-usable, plain-language errors |
| Documentation | PRD, TRD, architecture, schema, decisions, task list in the repo |
| Licensing | Project license planned MIT; ColdCase needs a LICENSE file; Understand-Anything is inspiration only (MIT) |

## 10. MVP Must-Haves

1. GitHub sign-in and repository intake by URL or GitHub picker (public repos).
2. Async analysis job with status polling and clear failure messages.
3. Architecture map with dependency graph, entry points, module summaries, and onboarding guide.
4. Hotspot detection and case files with verified receipts (reuse ColdCase).
5. **File View** joining structure and history.
6. One configurable OpenAI-compatible model adapter; free endpoint or Ollama.
7. Minimal evaluation harness recording verification pass rate, token usage, and latency.
8. PostgreSQL persistence and local Docker setup; basic tests.

## 11. Nice-to-Have (Later)

- GitHub App with `push` webhooks for incremental updates.
- Private repository support with a privacy notice.
- BYOK settings with encrypted keys and session-only mode (see deferred `BYOK-SPEC.md`).
- Impact check for a list of changed files.
- Export to Markdown/PDF, shareable read-only links, search.
- Live streaming (SSE), pause/resume of jobs.
- Dark mode, graph layout controls, usage dashboard.

## 12. User Journeys

### Journey A: Explore a repository

1. Signs in with GitHub.
2. Pastes a public repo URL or picks a repo from the list.
3. Sees the job current step; the page polls while it runs.
4. Opens the architecture map and reads the onboarding guide.
5. Browses hotspots, opens a case file, clicks a receipt to see the original commit/PR/issue.
6. Opens File View for a file and sees dependencies beside its history.

### Journey B: No model available or quota reached

1. Job runs but the model endpoint is missing, fails, or hits a free daily limit.
2. The job finishes with partial results: the map, entry points, hotspot list, and raw evidence are still shown.
3. AI text (guide, summaries, claims) is marked "not generated / failed" with a clear reason.
4. The user can retry later. No fake text is shown.

### Journey C: Self-hoster

1. Clones the repo, copies `.env.example`, sets GitHub OAuth values, a model base URL/key/model (or Ollama), and the database URL.
2. Runs `docker compose up`.
3. Analyzes a small public repository on their own machine.

## 13. MVP Scope

**In scope:** small public repositories; GitHub OAuth sign-in; add by URL or picker; single job runner with polling; architecture map (JS/TS + Python); ColdCase history module; File View; PostgreSQL; one OpenAI-compatible adapter; evaluation harness; local Docker; optional free-tier deploy.

**Indicative timeline** _(solo developer, agent-assisted)_

| Phase | Dates | Output |
|---|---|---|
| 0–1. Slim docs + spike | Dec 20 – Dec 31, 2026 | Updated docs; one-day spike: clone a repo once, map facts, run ColdCase with one free model, measure tokens/time |
| 2. MVP vertical slice | Jan 1 – Jan 11, 2027 | Sign in, add repo, job polling, map, case files, File View, Postgres |
| 3. Stabilize and evaluate | Jan 12 – Feb 15, 2027 | Tests, fixes, evaluation results, polish, optional live deploy |
| 4. Harden, report, demo | Feb 16 – Mar 15, 2027 | Hardening, report, demo script with saved results, limitations |

> Schedule risk: the coding credit ends January 11, 2027. Docs and spike must finish before Jan 1 so the build window is used on the vertical slice.

## 14. Out of Scope (deferred / not built)

- Understand-Anything plugin or code integration.
- GitHub App, push webhooks, incremental updates, PR review bot.
- Private repos, teams, organizations, SSO, RBAC, audit logs.
- BYOK UI, encrypted user keys, session-only keys (deferred; keep spec only).
- Separate provider SDKs and multi-provider settings UI.
- Queue services (pg-boss/Redis), live streaming (SSE), pause/resume.
- Vector search, embeddings, repository Q&A chat.
- Very large repositories/monorepos, mobile apps, code editing/generation.

## 15. Success Metrics

Targets are _proposed_ and replaced by measured baselines on a fixed set of 3–5 small public repos (plus one synthetic repo).

| Metric | How measured | Proposed target |
|---|---|---|
| Time to first insight | From adding repo to opening the map | Under 10 minutes for in-cap repos |
| Job completion | Completed jobs / started jobs | 90%+ on test repos (with model available) |
| File View usefulness | Small user test (5–8 people) | Average 4/5 or higher |
| Self-host setup | Time to run locally from guide | Under 15 minutes |
| Structural accuracy | Compare dependency edges and entry points with hand-checked ground truth | Precision 85%+, recall 70%+ (assumption) |
| Claim accuracy (receipts) | Manual audit of ~30 shown receipts | 90%+ supported |
| Verification pass rate | Verified claims / drafted claims | Reported per model/prompt version |
| Hallucination rate (shown) | Unsupported shown receipts / audited receipts | 5% or lower; zero receipts with non-existent source |
| Token usage / calls | Per job and per step | Within caps (proposed 20–30 calls, ~250k tokens max) |
| Page load | Stored pages and File View | Under 1.5 s at 95th percentile |
| Failure/retry rate | Calls ending in each error code | `BAD_OUTPUT` after retry below 5% |

## 16. Assumptions and Risks

### Assumptions

- A1. ColdCase's pipeline can be adapted to return a snapshot, share a clone, and use a configurable model adapter (Phase 1 spike).
- A2. Free model endpoints or small local models can produce output that passes the verifier often enough to be useful (to measure).
- A3. Small public repositories are enough to demonstrate value.
- A4. Free-tier hosting/DB limits are enough for a demo-scale audience.
- A5. One developer with coding agents can deliver the trimmed MVP in the timeline.

### Risks

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | Free model rate limits/daily quotas stop jobs | High | Medium | Small caps; caching; clear partial result; retry later; pre-analyzed demos |
| R2 | Bad model output (invalid JSON, weak claims) | High | High | Schema validation; strict verifier; inferred claims capped at LOW; eval harness |
| R3 | Provider/model changes or retirement | Medium | Medium | Env-configured base URL and model names; Ollama fallback |
| R4 | Hallucinated history shown as fact | Medium | High | Only quote-verified stated claims trusted; receipts link to source; guesses labeled |
| R5 | Prompt injection via repository text | Medium | High | Delimiters; no tools/actions from model output; evidence-ID checks; verifier |
| R6 | Key leakage | Low | High | Model key stays in server env; never returned/logged; no BYOK storage in MVP |
| R7 | ColdCase refactor issues (shared clone, snapshot return, mock fallback) | Medium | Medium | Phase 1 spike; small incremental changes with tests |
| R8 | Coding credit expires Jan 11, 2027 | High | High | Finish docs/spike by Dec 31; vertical slice first; free tools after |
| R9 | Scope creep | Medium | Medium | Strict MVP list; future list; small docs |
| R10 | Hosting sleep/compute limits | Medium | Medium | Local Docker primary; saved demo results; poll only during active jobs |
| R11 | License missing on ColdCase / upstream | Low | Medium | Add MIT LICENSE files; Understand-Anything used as idea only |

## 17. Open Questions

1. Which free model endpoint/model do we use as the default in `.env.example` and onboarding (measure in spike)?
2. Exact default caps (repo size, files, hotspots, commits, calls) after the spike.
3. Which 3–5 repositories form the fixed evaluation set (plus one synthetic)?
4. GitHub OAuth app scopes needed for sign-in and repo picker (public repos only) — verify in spike.
5. Confirm current free-tier terms for Neon, Render, Cloudflare Pages/Vercel, and GitHub Actions.
