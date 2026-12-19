# Product Requirements Document: Trace Harbor

|||
|---|---|
|**Version**|0.1 (draft, planning stage)|
|**Date**|December 19, 2026|
|**Product owner**|Siddiq (solo developer, final-year college project)|
|**Status**|Nothing is built yet. Every feature below is _planned_.|
|**Related documents**|`README.md`, `BYOK_SPEC.md`, TRD (to be written), ADRs (to be written)|

> **How to read the targets in this document.** Numeric targets (latency, accuracy, token budgets) are _proposed starting values_. They must be replaced with measured baselines after the first real test runs in Phase 1 and Phase 3. Where a value is an assumption, it is marked as one.

---

## 1. Product Name

**Trace Harbor**

## 2. One-Line Product Description

An open-source web platform that shows developers _how a codebase is structured_ and _why its most important files look the way they do_, backed by verifiable evidence from the repository's own history.

## 3. Problem Statement

Developers who join an unfamiliar repository, or return to an old one, face two recurring gaps:

1. **Structural blindness.** Reading files one by one does not reveal module boundaries, dependencies, entry points, or what else is affected when a file changes.
2. **Historical amnesia.** `git blame` shows who last touched a line, but not _why_ a workaround exists, which bug or incident caused it, or which regression a "cleanup" might bring back.

Existing tools tend to cover only one side: code-navigation and architecture tools show structure but not reasons, while history tools show raw commits but not an explained, checkable story. AI summarizers can sound confident but may invent explanations that the repository does not support. There is no simple, free, open-source tool that joins structure and history in one place **and checks the AI's claims against real evidence**.

## 4. Target Users

| Persona                             | Description                                                                                      | Primary need                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| **New contributor (primary)**       | A developer, student or open-source contributor joining an unfamiliar small or medium repository | Understand the layout and the reasons behind risky files quickly |
| **Maintainer of a small project**   | Owns a small open-source repo and wants contributors to onboard faster                           | A ready-made onboarding guide and a record of past decisions     |
| **Reviewer or returning developer** | Revisits a codebase after months, or must judge a change to an unfamiliar file                   | See what depends on a file and what past problems shaped it      |
| **Self-hoster / tinkerer**          | Runs the tool locally with their own model key or local model                                    | Setup in minutes, full control of data                           |

Not targeted in the MVP: large enterprises, teams needing SSO and audit logs, or users with very large monorepos.

## 5. User Pain Points

- "I cannot tell which parts of this repository matter or where to start."
- "If I change this file, I do not know what else might break."
- "There is a strange workaround here, and nobody remembers why it exists."
- "The commit messages are short and the pull request discussions are scattered across issues."
- "AI summaries sound right but I cannot tell whether they are true."
- "I do not want to pay for yet another AI subscription, and I do not want my code sent somewhere I did not choose."

## 6. Proposed Solution

Trace Harbor combines two analysis modules behind one 3-tier web application (Frontend, Backend, Database).

1. **Architecture and Onboarding module** (based on Understand-Anything). Maps repository structure, module boundaries, dependencies and entry points, and writes a plain-language onboarding guide.
2. **Historical Evidence module** (based on ColdCase). Finds hotspot files, collects related commits, blame data, pull requests and issues, has a model draft explanations ("claims"), and then **verifies each claim with deterministic, non-AI checks** against the collected evidence. Only verified claims become "receipts" in a case file.
3. **File View** (the combined feature). Selecting a file shows its architectural position (what it depends on, what depends on it) next to its verified history. This is a join of the two modules' stored outputs and needs no extra model calls.

Supporting design decisions:

- **Bring your own key (BYOK).** Users supply their own model provider key (see `BYOK_SPEC.md`). The project owner supplies no shared key.
- **Simple repository intake.** Paste a repository URL or connect through GitHub OAuth, then clone and analyze. A GitHub App with push webhooks for incremental updates is a later stretch goal.
- **Built on free resources.** Free-tier hosting and databases, free model tiers or local models.
- **Pull-request review is out of scope.** PR-Agent and automated PR comments were removed from the plan to keep the project achievable.

## 7. Product Goals

### Product goals

- PG1. Reduce the time for a newcomer to understand a small repository's layout and key risks.
- PG2. Make every historical explanation **checkable**, with a link to the evidence behind it.
- PG3. Be usable with zero paid services: free hosting, user-supplied keys, optional local models.
- PG4. Be easy to self-host.

### Project goals (final-year project)

- PJ1. Deliver a working end-to-end vertical slice: repository in, architecture map and case files out, visible in the dashboard.
- PJ2. Follow and document a real software development lifecycle (research, PRD, architecture, build, test, deploy).
- PJ3. Produce measured evaluation results (accuracy, verification pass rate, token usage, latency) for the final report and viva.
- PJ4. Complete the main build while the time-limited coding credit is still available (credit expires January 11, 2027).

## 8. User Stories

**Onboarding and structure**

- US1. As a new contributor, I want to paste a repository URL and get an architecture overview, so I know where to start.
- US2. As a new contributor, I want a written onboarding guide that lists entry points and main modules, so I can read the code in a sensible order.
- US3. As a developer, I want to see what depends on a file, so I understand the impact of changing it.

**History and evidence**

- US4. As a developer, I want a list of hotspot files, so I know which files are risky or frequently changed.
- US5. As a developer, I want a case file explaining why a hotspot looks the way it does, with links to the commits, pull requests or issues that prove it.
- US6. As a skeptical user, I want unverified claims to be hidden or clearly marked, so I am not misled by the AI.

**Combined view**

- US7. As a reviewer, I want one page per file that shows its structure and history together, so I can judge a change quickly.

**Keys, privacy and control**

- US8. As a user, I want to enter my own model key and have it validated, so I control cost and privacy.
- US9. As a privacy-conscious user, I want a "use for this run only" option, so my key is not kept.
- US10. As a user on a free quota, I want to see an estimate before a run and a pause-and-resume option if my limit is reached, so a job never fails silently.
- US11. As a self-hoster, I want to run the whole system locally with environment variables and an optional local model.

**Account and data**

- US12. As a user, I want to sign in with GitHub and see only my own analyses.
- US13. As a user, I want to delete a repository's analysis and my saved keys at any time.

## 9. Functional Requirements

### 9.1 Account and repository intake

- FR1. Users sign in with GitHub OAuth.
- FR2. Users can add a repository by pasting a URL (public repositories in the MVP) or by selecting one through OAuth access.
- FR3. The backend validates the URL, checks size limits before cloning, and rejects repositories over the configured caps with a clear message.
- FR4. Clones happen in an ephemeral, sandboxed workspace that is deleted after the job finishes.

### 9.2 Jobs and processing

- FR5. Analysis runs as an asynchronous job through a queue and background workers. The API responds immediately with a job id.
- FR6. Job states: `queued`, `running`, `paused_rate_limited`, `failed`, `completed`, `cancelled`. Progress is reported per step.
- FR7. A paused or failed job can be resumed without repeating completed steps.
- FR8. Results are stored; reopening a repository never re-runs analysis unless the user asks.

### 9.3 Architecture and onboarding module

- FR9. Produce a module and dependency graph, a list of entry points, and a directory/module summary.
- FR10. The dependency graph and entry points come from **code analysis, not the model**. The model is used only to write explanatory text on top of them.
- FR11. Produce a plain-language onboarding guide stored with the graph.

### 9.4 Historical evidence module

- FR12. Identify hotspot files using history signals (for example change frequency), limited to a configurable maximum.
- FR13. For each hotspot, collect related commits, blame information and, when available through GitHub, linked pull requests and issues.
- FR14. The model drafts claims about why the file looks as it does, each citing specific evidence items.
- FR15. A deterministic verifier checks every claim against the collected evidence (for example: the cited commit exists, touches the file, and the claim's key facts appear in the cited material). Only claims that pass are shown as receipts.
- FR16. Claims that fail verification are discarded, and the failure is recorded for evaluation metrics (never shown as facts).
- FR17. Each case file links every receipt to its source (commit, PR or issue URL).

### 9.5 Dashboard (frontend)

- FR18. Repository list with job status.
- FR19. Architecture view: interactive module graph plus the onboarding guide.
- FR20. Hotspot list and case file pages with receipts.
- FR21. **File View** showing dependencies and dependents beside verified history for the selected file.
- FR22. Model provider settings page, job start dialog with usage estimate, and paused-job controls (resume, switch credential, cancel).

### 9.6 AI-specific requirements

**Model selection**

- AI1. A **Shared Model Service** is the only component that talks to model providers. Modules never call providers directly.
- AI2. Supported provider types in the MVP: Gemini, Groq, OpenRouter, any OpenAI-compatible endpoint, and Ollama (local or self-hosted).
- AI3. The user selects provider and model per credential. Model names are user-editable or fetched from the provider, never hard-coded as the only choice, because free model names change often.
- AI4. Each job uses only its owner's credential. There is no shared or default key.
- AI5. Optional per-task model override (for example a larger-context model for onboarding guides and a faster model for claim drafting) is a nice-to-have, not an MVP requirement.

**Prompt handling**

- AI6. Prompts are stored as versioned templates in the repository (not inline strings), each with a version id recorded alongside outputs so results can be traced to a prompt version.
- AI7. Evidence is packed into prompts under a **token budget**: evidence is ranked, trimmed and truncated deterministically so a prompt never exceeds the model's context limit. On `CONTEXT_TOO_LONG`, repack smaller and retry once.
- AI8. Repository content is **untrusted input**. Prompts must clearly separate instructions from repository text (for example with delimiters), and the model's output must never be allowed to trigger actions. Credentials never appear in any prompt.
- AI9. Claim drafting requests structured JSON output. Output that fails schema validation is retried once with a stricter prompt, then the step is marked failed (never silently accepted).
- AI10. Temperature is set low for claim drafting and evidence-based tasks to favor consistency.

**Streaming**

- AI11. Job progress is streamed to the browser (server-sent events or equivalent) so users see step-by-step status without polling the whole page.
- AI12. For long text such as the onboarding guide, the system should support token streaming from providers that offer it, falling back to a single response when they do not. Streaming of partial _claims_ is not required, because claims are only shown after verification.

**Latency and time limits** _(proposed targets; calibrate after measurement)_

- AI13. Job submission returns a job id in under 2 seconds.
- AI14. First progress event reaches the browser within 5 seconds of job start.
- AI15. Per model call timeout: 60 seconds, with up to 3 retries using exponential backoff and jitter for short rate limits and server errors.
- AI16. End-to-end analysis of a small repository (within the configured caps) is targeted to finish within about 10 minutes on a typical free-tier provider, excluding any paused time.
- AI17. File View and all stored-result pages load in under 1.5 seconds, because they make no model calls.
- AI18. A hard cap on model calls per job (configurable) prevents runaway usage.

**Reliability of AI behavior**

- AI19. Provider failures map to normalized error codes (`INVALID_KEY`, `RATE_LIMITED`, `QUOTA_EXHAUSTED`, `MODEL_NOT_FOUND`, `CONTEXT_TOO_LONG`, `PROVIDER_UNAVAILABLE`, `BAD_OUTPUT`) with defined worker behavior, as specified in `BYOK_SPEC.md`.
- AI20. Per-job usage (calls, input tokens, output tokens, retries, pauses, latency) is recorded without storing prompts or keys.

### 9.7 Key handling

- FR23. Bring-your-own-key behavior, encryption at rest, session-only mode, validation, URL safety and deletion are defined in `BYOK_SPEC.md` and are requirements of this PRD.

## 10. Non-Functional Requirements

|Area|Requirement|
|---|---|
|**Security**|HTTPS only; keys encrypted at rest and never returned to the browser or logged; per-user data isolation; sandboxed, ephemeral clone workspaces; SSRF protection for custom provider URLs; input validation on all routes|
|**Privacy**|Clear notice that code snippets go to the user's chosen provider; user can delete analyses and keys; local-model option for private code|
|**Performance**|Stored-result pages under 1.5 s; background jobs never block the web API|
|**Scalability (design only)**|Stateless workers that can scale by queue depth; separate queues for heavy onboarding and light tasks are a later phase. The MVP targets a handful of concurrent users|
|**Reliability**|Jobs are resumable; failures produce clear messages; no silent data loss; partial results are saved|
|**Cost**|Entire system runs on free tiers for hosting and database; no required paid service|
|**Portability**|One `docker-compose` setup with API, worker and PostgreSQL for self-hosting|
|**Maintainability**|Provider adapters and prompt templates are isolated and versioned; module code is separated from the web layer|
|**Observability**|Structured logs with secret redaction; job and model-call metrics (counts, latency, errors)|
|**Accessibility and usability**|Responsive layout; keyboard-usable navigation; plain-language error messages|
|**Documentation**|PRD, TRD, ADRs, data model, API contract, test plan, threat model and agent task specs kept in the repository|
|**Licensing**|Check licenses of Understand-Anything and ColdCase before reuse; choose the project's own license consistently with them|

## 11. Core Features (MVP must-haves)

1. GitHub sign-in and repository intake by URL.
2. Asynchronous analysis jobs with progress, pause, resume and cancel.
3. Architecture map with dependency graph, entry points and onboarding guide.
4. Hotspot detection and case files with verified receipts.
5. **File View** joining structure and history.
6. BYOK model provider settings with validation, usage estimate and session-only mode.
7. Shared Model Service with provider adapters and normalized errors.
8. Minimal evaluation harness that records verification pass rate, token usage and latency per run.

## 12. Nice-to-Have Features

- GitHub App with `push` webhooks for incremental updates (planned for the stabilization phase).
- "Impact check": paste a list of changed files and see affected modules and their history (the same join as File View).
- Private repository support through OAuth, with clear privacy warnings.
- Per-task model overrides.
- Export of the onboarding guide and case files as Markdown or PDF.
- Search across case files.
- Shareable read-only links to an analysis.
- Dark mode and graph layout controls.
- Usage dashboard per provider.

## 13. User Journeys

### Journey A: New contributor explores a repository

1. Signs in with GitHub.
2. Opens Settings, chooses a provider, pastes a key, and sees "key verified."
3. Pastes a repository URL. The app shows an estimate ("about N model calls") and the caps that apply.
4. Starts the analysis and watches live progress.
5. Opens the architecture map and reads the onboarding guide.
6. Browses hotspots, opens a case file, and clicks a receipt to see the original commit or issue.
7. Opens File View for a file they plan to change and sees dependents and past bugs side by side.

### Journey B: Provider limit reached

1. Job is running when the user's provider returns a quota error.
2. The worker retries briefly, then pauses the job and records progress.
3. The user sees: "Your provider's daily limit was reached." Actions: Resume later, Switch credential, Cancel.
4. The user switches to another key and resumes. Finished steps are not repeated.

### Journey C: Privacy-conscious one-time run

1. User picks "Use for this run only" and enters a key.
2. Job runs. The key is deleted when the job ends or expires.
3. The user later deletes the analysis from the dashboard.

### Journey D: Self-hoster

1. Clones the repository, copies `.env.example`, sets the encryption key and an Ollama URL.
2. Runs `docker compose up`.
3. Analyzes a small repository entirely on their own machine.

## 14. MVP Scope

**In scope**

- Two modules (architecture and historical evidence) running on **small public repositories** within configured size caps.
- GitHub OAuth and URL intake; single queue and worker process; PostgreSQL storage.
- Dashboard: repository list, architecture view, onboarding guide, hotspots, case files, File View.
- BYOK with the listed providers, validation, session-only mode, usage estimate, pause and resume.
- Progress streaming.
- Basic evaluation harness and logging of usage metrics.
- Free-tier deployment of the dashboard, API/worker and database, plus a `docker-compose` self-hosting path.
- Core documentation pack for the project report.

**Indicative timeline** _(assumption: solo developer; agent-assisted coding)_

|Phase|Dates|Output|
|---|---|---|
|0. Product definition and research|Dec 20 - Dec 22, 2026|Product brief, competitor table, this PRD finalized|
|1. Technical spikes|Dec 23 - Dec 26|License check; each module run on a test repo; stub model service; first token and latency measurements|
|2. Documentation and agent specs|Dec 27 - Dec 31|TRD, ADRs, data model, API contract, test plan, threat model, agent task specs|
|3. Core build with time-limited coding credit|Jan 1 - Jan 11, 2027|Vertical slice: repository in, map and case files out, shown in dashboard|
|4. Stabilize and evaluate|Jan 12 - Feb 15|Tests, evaluation results, incremental updates (stretch), UX polish|
|5. Deploy, harden, report|Feb 16 - Mar 15|Free-tier deployment, security review, demo repositories, report and presentation|

> **Schedule risk:** the coding credit window is short (about 23 days from the PRD date, and only about 11 days of it is for building). Phases 0 to 2 must stay tight and produce precise task specs for the coding agent.

## 15. Out-of-Scope Features

- Automated pull-request review, PR summaries, or posting comments on GitHub (PR-Agent integration was removed).
- Any shared or project-provided model key, billing, credits, or paid plans.
- Team or organization accounts, SSO, role-based access control, audit logs.
- Multi-tenant production hardening and autoscaling GPU or inference clusters (designed and documented only).
- Support for very large repositories or monorepos.
- Real-time collaboration or comments inside the app.
- Code editing, code generation, or automated fixes.
- Mobile apps.
- Analysis of non-Git version control systems.
- A guarantee that analysis is complete or correct for every language or repository layout (supported languages will be listed after Phase 1 spikes).

## 16. Success Metrics

Targets are _proposed_ and will be replaced by measured baselines after the first evaluation runs. Measure on a fixed set of 3 to 5 small repositories chosen in Phase 1 (varying in language and history quality).

### Product and usage metrics

|Metric|Definition|Proposed target|
|---|---|---|
|Time to first insight|From adding a repository to opening the architecture view|Under 10 minutes for in-cap repositories|
|Onboarding completion|Share of started jobs that complete (including resumed)|90% or higher on test repositories|
|File View usefulness|Rating from a small user test (5 to 8 people) answering "Did this help you understand the file?"|Average 4 out of 5 or higher|
|Setup success|Share of test users who add a working key without help|80% or higher|
|Self-host setup|Time for a new person to run locally from the guide|Under 15 minutes|

### AI quality metrics

|Metric|How it is measured|Proposed target|
|---|---|---|
|**Structural accuracy**|Compare generated dependency edges and entry points with a hand-checked ground truth on the test repositories: precision and recall|Precision 85% or higher; recall 70% or higher (assumption; adjust after baseline)|
|**Claim accuracy (receipts)**|Manual audit of a random sample (for example 30 receipts): is each claim supported by the linked evidence?|90% or higher of shown receipts judged supported|
|**Verification pass rate**|Claims passing the deterministic verifier divided by claims drafted, per model|Reported per model and prompt version; no fixed target, used for comparison|
|**Hallucination rate (drafted)**|Share of drafted claims rejected by the verifier because evidence does not support them|Tracked and reported; goal is a downward trend across prompt versions|
|**Hallucination rate (shown)**|Share of _displayed_ receipts found unsupported in the manual audit|5% or lower; zero tolerance for receipts with a non-existent source|
|**Token usage**|Input and output tokens per completed job and per step|Within the cap set from the Phase 1 measurement; recorded per run|
|**Model calls per job**|Number of provider requests, including retries|At or below the configured hard cap|
|**Response time (jobs)**|Total job duration excluding paused time|About 10 minutes or less for in-cap repositories|
|**Response time (pages)**|Load time of stored-result pages and File View|Under 1.5 seconds at the 95th percentile|
|**Model call latency**|Median and 95th percentile per provider|Reported; calls time out at 60 seconds|
|**Failure and retry rate**|Share of calls ending in each normalized error code|Reported; `BAD_OUTPUT` after retry below 5%|

### Security metrics

- Zero plaintext keys found in database dumps, logs or API responses (automated tests).
- All BYOK acceptance criteria in `BYOK_SPEC.md` pass.

## 17. Risks and Assumptions

### Assumptions

- A1. The two upstream modules can be run as libraries or commands whose outputs can be stored and joined (to be verified in Phase 1).
- A2. Free model tiers or local models can produce structured output good enough to pass the verifier at a reasonable rate (to be measured).
- A3. Small public repositories are sufficient to demonstrate the product's value.
- A4. Users are willing to supply their own keys.
- A5. Upstream licenses allow reuse in an open-source project (to be checked).
- A6. Free-tier hosting is sufficient for a demo-scale audience.
- A7. One developer with coding agents can deliver the MVP in the planned timeline.

### Risks

|#|Risk|Likelihood|Impact|Mitigation|
|---|---|---|---|---|
|R1|**API rate limits or quotas** on user keys stop jobs|High|Medium|Usage estimate before runs; backoff and retry; pause and resume; hard caps; fallback to another credential; small repo limits|
|R2|**Bad model outputs** (invalid JSON, wrong claims, weak guides)|High|High|Structured output with schema validation; low temperature; deterministic verifier drops unsupported claims; prompt versioning and evaluation; manual audits|
|R3|**Provider downtime or changes** (models retired, endpoints down)|Medium|Medium|Provider abstraction; user-selectable models; normalized errors; ability to switch provider; local Ollama option; pre-analyzed demo repositories for the viva|
|R4|**Hallucinated history shown as fact**|Medium|High|Only verified receipts are shown, each linked to its source; unverified claims hidden|
|R5|**Prompt injection** through malicious repository content|Medium|High|Treat repo text as untrusted; delimiters; no tool or action execution from model output; credentials never in prompts|
|R6|**Key leakage**|Low-Medium|Very high|Encryption at rest, redaction, no key in browser or logs, ownership checks, tests (`BYOK_SPEC.md`)|
|R7|**Privacy expectations**: free provider tiers may use submitted data|Medium|Medium|Explicit notice at key setup; recommend paid tier or local models for private code; public repositories only in the MVP|
|R8|**Integration difficulty**: two projects with different inputs and outputs|High|High|Early spikes; shared context schema defined in the TRD; extra time budgeted in Phase 4|
|R9|**Time-limited coding credit** expires January 11, 2027|High|High|Precise agent task specs; vertical slice first; commit often; use other tools for testing and deployment afterward|
|R10|**Scope creep** (too many features for a solo project)|High|Medium|Strict MVP list; out-of-scope list; enterprise features documented but not built|
|R11|**Hosting limits** (free-tier CPU, memory, sleep) slow or stop jobs|Medium|Medium|Size and time caps; resumable jobs; self-host path; pre-analyzed demos|
|R12|**License conflict** with upstream projects|Low-Medium|High|Check licenses in Phase 1 before committing to design|
|R13|**Abuse of the hosted service** (spam jobs, key testing)|Medium|Medium|Login required, per-user rate limits, validation lockout, repository caps|
|R14|**Unsupported languages or unusual repository layouts** give poor maps|Medium|Medium|State supported languages clearly; show confidence or limits in the UI|

## 18. Open Questions

1. What are the exact license terms of Understand-Anything and ColdCase, and what license will Trace Harbor use?
2. Which languages will the MVP officially support?
3. What exact caps (repository size, files, hotspots, model calls) apply after the first measured run?
4. Which provider is the recommended default for the free path in onboarding copy?
5. Will the hosted demo require login for every analysis, or allow limited public runs?
6. Which 3 to 5 repositories form the fixed evaluation set?