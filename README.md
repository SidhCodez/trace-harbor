# Trace Harbor

> **Proposed Platform — Planning & Architecture Stage**  
> Trace Harbor is a planned developer understanding and pull request (PR) assistance platform. It is not yet built; this document describes the proposed architecture, workflows, technical considerations, and roadmap.

Trace Harbor unifies **codebase architecture**, **historical evidence**, and **automated PR review** into a single workflow. Instead of treating each pull request as an isolated diff, Trace Harbor connects *how the system is structured*, *why the code was written or changed in the past*, and *what a reviewer needs to check right now*.

---

## Contents

- [Problem Statement](#problem-statement)
- [Core Modules & How They Connect](#core-modules--how-they-connect)
- [Proposed Architecture](#proposed-architecture)
- [Core Workflows](#core-workflows)
- [Model Hosting & Adaptation Notes](#model-hosting--adaptation-notes)
- [Scaling Strategy](#scaling-strategy)
- [Security & Privacy](#security--privacy)
- [Proposed Business Model](#proposed-business-model)
- [Project Scope & Path to Production](#project-scope--path-to-production)
- [Acknowledgments](#acknowledgments)

---

## Problem Statement

Developers joining an unfamiliar repository—or reviewing a complex pull request—face two recurring gaps:

1. **Structural blindness:** Reading individual files does not easily reveal module boundaries, data flows, or which components depend on a change.
2. **Historical amnesia:** `git blame` shows *who* last touched a line, but not *why* a workaround exists, which incident triggered it, or what regression a "cleanup" might reintroduce.

General-purpose AI PR reviewers often inspect only the diff and nearby lines. Without architectural and historical context, they risk approving subtle regressions or giving generic feedback. Trace Harbor is designed to close both gaps before a review comment is ever posted.

---

## Core Modules & How They Connect

Trace Harbor integrates three upstream concepts into one cohesive pipeline:

1. **Architecture & Onboarding (based on Understand-Anything)**  
   Maps repository structure, module boundaries, dependency relationships, and entry points to generate navigable architecture views and onboarding guides.

2. **Historical Evidence (based on ColdCase)**  
   Analyzes commit history, `git blame`, pull requests, and issue discussions to produce verifiable "receipts" explaining why critical or frequently changed files look the way they do.

3. **PR Assistance (based on PR-Agent)**  
   Generates PR summaries, walks through diffs, and posts targeted review comments and risk checks directly on GitHub pull requests.

### How the Modules Connect

- **Onboarding -> PR Review:** Understand-Anything supplies *structural context* ("what components does this file belong to, and what depends on it?"), while ColdCase supplies *temporal context* ("what past bugs, incidents, or design decisions shaped this file?"). PR-Agent consumes both as structured context when evaluating a PR diff.
- **PR Review -> Continuous Knowledge:** When a pull request is merged, its diff, review discussion, and linked issues become new historical evidence for ColdCase and trigger incremental structural updates in Understand-Anything.

---

## Proposed Architecture

Trace Harbor is designed around an event-driven, decoupled architecture:

- **GitHub App:** Serves as the integration boundary with GitHub. It manages repository installations, OAuth/permissions, webhook ingestion (`pull_request`, `push`, installation events), and posting PR comments/checks.
- **Background Workers:** An asynchronous job queue and worker pool that run repository cloning, Understand-Anything analysis, ColdCase evidence pipelines, and PR-Agent reviews without blocking webhook acknowledgments.
- **Shared Model Service:** A centralized internal inference gateway used by all three modules. Rather than each module calling separate external LLM providers independently, all prompt execution, model routing, retries, and token budgeting flow through this service.
- **Data & Artifact Store:** Persists repository metadata, architectural graphs, ColdCase evidence snapshots, and job state (planned on PostgreSQL plus object/blob storage for snapshots).

```mermaid
flowchart LR
    GH["GitHub (Repos & PRs)"] <-->|Webhooks & Comments| APP["GitHub App & API Gateway"]
    DEV["Developer"] -->|Views Onboarding & Evidence| UI["Web Dashboard (Planned)"]
    UI <--> APP
    APP -->|Enqueue Jobs| Q["Job Queue"]
    Q --> W["Background Workers"]

    subgraph Modules["Analysis & Review Modules"]
        UA["Understand-Anything (Architecture)"]
        CC["ColdCase (Historical Evidence)"]
        PRA["PR-Agent (PR Review)"]
    end

    W --> UA
    W --> CC
    W --> PRA

    UA <--> DB[("Database & Snapshot Store")]
    CC <--> DB
    PRA <--> DB

    UA --> MS["Shared Model Service"]
    CC --> MS
    PRA --> MS
    MS --> LLM["Model Runtime (e.g., Ollama / Llama on EC2)"]
```

---

## Core Workflows

### 1. Repository Onboarding Workflow

1. A developer or maintainer installs the **Trace Harbor GitHub App** on a target repository.
2. The GitHub App verifies the installation event and enqueues an initial onboarding job.
3. A **Background Worker** shallow-clones (or fetches history for) the repository in an isolated workspace.
4. **Understand-Anything** builds the architectural map, module dependency graph, and high-level onboarding guide.
5. **ColdCase** identifies repository hotspots (frequently changed or critical files), gathers linked commits/PRs/issues, and generates verified historical case files via the **Shared Model Service**.
6. Results are saved to the database/snapshot store, allowing new contributors to browse both *how the codebase is organized* and *why key files evolved* in one place.

### 2. Pull Request Review Workflow

1. A developer opens or updates a pull request on GitHub.
2. The **GitHub App** receives the `pull_request` webhook, validates its signature, and enqueues a high-priority PR review job.
3. A **Background Worker** fetches the PR diff and queries the stored outputs of the other two modules for the modified files:
   - From **Understand-Anything:** affected modules, upstream/downstream dependents, and architectural boundaries.
   - From **ColdCase:** historical receipts, past bug fixes, and prior design decisions tied to the touched files or lines.
4. **PR-Agent** combines the diff with this structural and historical context, calling the **Shared Model Service** to synthesize a grounded summary and targeted review comments (for example, flagging when a PR removes a safeguard added in an earlier incident).
5. The worker returns the review payload to the **GitHub App**, which posts the summary and inline comments to the pull request.

---

## Model Hosting & Adaptation Notes

We are currently evaluating **Ollama running a Llama-family model on AWS EC2** behind the Shared Model Service. Keeping inference inside our own AWS VPC reduces external data exposure and simplifies cost predictability compared to routing every repository through multiple third-party LLM APIs.

### Required Adaptation for ColdCase

ColdCase currently relies on hosted cloud APIs (such as Groq and Gemini) for claim drafting and repository era summarization. Moving it onto the Shared Model Service with a self-hosted Llama model via Ollama will require:

- **Provider abstraction:** Replacing direct Groq/Gemini SDK calls in ColdCase with a unified client targeting the Shared Model Service.
- **Prompt & structured-output tuning:** Adjusting ColdCase's claim-generation and JSON formatting prompts so Llama models reliably produce outputs that pass ColdCase's deterministic verification checks.
- **Context-window budgeting:** Adapting ColdCase's evidence-packing step to fit the effective context window and throughput limits of the chosen EC2-hosted Llama instance.

---

## Scaling Strategy

Trace Harbor's workload splits naturally into **heavyweight batch indexing** (initial onboarding) and **latency-sensitive incremental tasks** (PR reviews):

- **Queue Separation:** Dedicated queues/priorities for PR review jobs vs. initial repository indexing so large onboarding runs do not delay PR feedback.
- **Incremental Updates:** After the initial onboarding run, `push` webhooks trigger incremental updates only for changed files and new commits rather than re-analyzing the entire repository.
- **Horizontal Worker Scaling:** Stateless background workers can scale out independently based on queue depth, while the Shared Model Service manages concurrency and request batching.
- **GitHub API Rate-Limit Management:** Caching fetched PR/issue metadata locally and using conditional requests (ETags) to avoid exhausting GitHub App installation rate limits.

---

## Security & Privacy

Because Trace Harbor processes proprietary source code and internal discussions, security is a core architectural requirement:

- **Least-Privilege GitHub App Permissions:** Scoped strictly to repositories explicitly authorized by the installing organization, requesting only required read/write permissions (contents, pull requests, issues/metadata).
- **Webhook Verification:** All incoming GitHub webhooks must be authenticated via HMAC-SHA256 signature verification before any job is enqueued.
- **Isolated Execution:** Background workers clone repositories into ephemeral, sandboxed workspaces that are wiped after job completion.
- **VPC-Isolated Inference:** Hosting Ollama + Llama on AWS EC2 inside a private subnet ensures source code snippets and commit histories do not leave the platform's controlled infrastructure during inference.
- **Tenant Isolation:** Logical separation of repository indices, snapshots, and cached metadata per GitHub installation ID.

---

## Proposed Business Model

Trace Harbor is planned as an **open-core** platform (specific pricing and tier limits will be defined after MVP validation):

- **Community / Self-Hosted Tier:** Open-source core aimed at individual developers, students, and small teams who want to run the GitHub App, workers, and local Ollama models on their own infrastructure.
- **Hosted Team / Organization Tier (Planned):** A managed cloud offering providing hosted workers, managed model endpoints, persistent dashboards, and zero-setup GitHub App installation.
- **Enterprise / VPC Deployment (Planned):** Dedicated or customer-VPC deployments with SSO, audit logging, stricter retention controls, and custom model-endpoint support.

---

## Project Scope & Path to Production

Trace Harbor is structured to be achievable as a **capstone/student engineering project** while maintaining a clean architectural path toward a production service.

### Phase 1: Student Project Scope (MVP)

- **Goal:** Prove end-to-end integration of all three modules on small-to-medium repositories.
- **Deliverables:**
  - Minimal GitHub App handling `installation` and `pull_request` webhooks.
  - Single-queue background worker running Understand-Anything, ColdCase, and PR-Agent sequentially or in a simple pipeline.
  - Shared Model Service wrapper pointing to a single AWS EC2 instance running Ollama + Llama (including the ColdCase provider adaptation).
  - Basic persistence (SQLite or single PostgreSQL instance) and PR comment output on GitHub, plus a minimal read-only web view for onboarding/case files.

### Phase 2: Stabilization & Incremental Analysis

- **Goal:** Improve speed, reliability, and developer UX.
- **Deliverables:**
  - Separate priority queues for onboarding vs. PR reviews.
  - Incremental updates on `push` events instead of full re-indexing.
  - Full PostgreSQL schema for multi-repo state, job tracking, and cached GitHub metadata.
  - Evaluation suite measuring ColdCase verification pass rates and PR comment usefulness on Llama models.

### Phase 3: Production Readiness

- **Goal:** Multi-tenant reliability, security hardening, and scale.
- **Deliverables:**
  - Horizontally scaled worker pools and autoscaling GPU/inference nodes behind the Shared Model Service.
  - Organization-level dashboards, role-based access control, and audit logging.
  - Observability (structured logging, queue latency metrics, model failure fallbacks).

---

## Acknowledgments

Trace Harbor builds directly on the ideas and foundations of three upstream projects:

- **Understand-Anything** — for codebase architecture mapping and developer onboarding workflows.
- **ColdCase** — for evidence-backed historical analysis, hotspot detection, and claim verification.
- **PR-Agent** — for automated pull request summarization, walkthroughs, and review assistance.
