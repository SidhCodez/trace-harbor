# Trace Harbor

> **Proposed Platform — Planning & Architecture Stage**  
> Trace Harbor is a planned developer understanding platform that connects codebase architecture with historical evidence. It is not yet built; this document describes the proposed 3-tier architecture, workflows, technical considerations, and roadmap.

Trace Harbor unifies **codebase architecture** and **historical evidence** into a single workflow. Instead of reading a file in isolation, Trace Harbor is designed to connect *how the system is structured* with *why the code was written or changed in the past*, and to present both together per file and per module in one dashboard.

---

## Contents

- [Problem Statement](#problem-statement)
- [Core Modules & How They Connect](#core-modules--how-they-connect)
- [Proposed Architecture](#proposed-architecture)
- [Core Workflows](#core-workflows)
- [Model Hosting & Adaptation Notes](#model-hosting--adaptation-notes)
- [Technology Stack](#technology-stack)
- [Free-Resources Constraint](#free-resources-constraint)
- [Scaling Strategy](#scaling-strategy)
- [Security & Privacy](#security--privacy)
- [Proposed Business Model](#proposed-business-model)
- [Project Scope & Path to Production](#project-scope--path-to-production)
- [Acknowledgments](#acknowledgments)

---

## Problem Statement

Developers joining an unfamiliar repository face two recurring gaps:

1. **Structural blindness:** Reading individual files does not easily reveal module boundaries, data flows, or which components depend on a change.
2. **Historical amnesia:** `git blame` shows *who* last touched a line, but not *why* a workaround exists, which incident triggered it, or what regression a "cleanup" might reintroduce.

Trace Harbor is designed to close both gaps by pairing an architecture map with verifiable historical receipts, so a developer can see a file's architectural position and the decisions that shaped it in the same view.

---

## Core Modules & How They Connect

Trace Harbor combines two upstream concepts into one cohesive pipeline:

1. **Architecture & Onboarding (based on Understand-Anything)**  
   Planned to map repository structure, module boundaries, dependency relationships, and entry points, and to generate navigable architecture views and onboarding guides.

2. **Historical Evidence (based on ColdCase)**  
   Planned to analyze commit history, `git blame`, pull requests, and issue discussions to produce verifiable "receipts" explaining why critical or frequently changed files look the way they do.

### How the Modules Connect

- **Structure + History:** Understand-Anything supplies *structural context* ("what components does this file belong to, what does it depend on, and what depends on it?"), while ColdCase supplies *temporal context* ("what past bugs, incidents, or design decisions shaped this file?"). The dashboard is planned to present both together per file and per module, joining their stored outputs without any extra model calls.
- **Continuous Knowledge Loop (Planned Later Phase):** New commits on `push` are planned to trigger incremental updates to both modules, so architecture and historical evidence stay reasonably fresh without re-analyzing the entire repository.

---

## Proposed Architecture

Trace Harbor is designed around an explicit **3-tier architecture**:

- **Frontend Tier:** A Next.js/React web dashboard hosted on Vercel is planned to provide a repository list, an architecture graph view, onboarding guides, a hotspot list, and case files with evidence receipts. A **file view** is planned to show a file's architectural position (what it depends on and what depends on it) next to its historical receipts. This view is a join over the two modules' stored outputs and requires no extra model calls.
- **Backend Tier:** A Node.js REST API with GitHub OAuth, a job queue with background workers that run Understand-Anything and ColdCase in ephemeral sandboxed workspaces, and the Shared Model Service. The Shared Model Service is a provider-abstraction layer whose default is free-tier hosted APIs (Gemini, Groq, OpenRouter free models). Local Ollama with a small model is intended for development and privacy demos. Ollama plus Llama on AWS EC2 is kept as a documented production option, not a build dependency, because GPU instances are not free.
- **Database Tier:** PostgreSQL (Neon or Supabase free tier) is planned to store users, repositories, jobs, architecture graphs, case files and evidence, and cached GitHub metadata. Large snapshots may go to object storage.

In the MVP, GitHub integration is simplified to **OAuth** and repository cloning. A **GitHub App with `push` webhooks** for incremental updates is planned for a later stabilization phase.

```mermaid
flowchart LR
    DEV["Developer"] -->|Uses| UI
    GH["GitHub (External)"]

    subgraph FE["Frontend Tier — Next.js/React Dashboard (Vercel)"]
        UI["Repository List · Architecture Graph · Onboarding Guides · Hotspot List · Case Files & Evidence Receipts · File View (Structure + History)"]
    end

    subgraph BE["Backend Tier — Node.js REST API & Workers"]
        API["REST API & GitHub OAuth"]
        Q["Job Queue"]
        W["Background Workers (Ephemeral Sandboxed Workspaces)"]
        UA["Understand-Anything (Architecture)"]
        CC["ColdCase (Historical Evidence)"]
        MS["Shared Model Service (Provider Abstraction)"]
        API -->|Enqueue Jobs| Q
        Q --> W
        W --> UA
        W --> CC
        UA --> MS
        CC --> MS
        MS -->|Default| LLM["Free-Tier Hosted APIs: Gemini, Groq, OpenRouter"]
        MS -.->|Dev & Privacy Demos| OL["Local Ollama (Small Model)"]
        MS -.->|Documented Production Option| EC2["Ollama + Llama on AWS EC2"]
    end

    subgraph DB["Database Tier — PostgreSQL & Object Storage"]
        PG[("PostgreSQL on Neon or Supabase Free Tier: users, repositories, jobs, graphs, case files, evidence, cached GitHub metadata")]
        OBJ[("Object Storage: Large Snapshots")]
    end

    UI <-->|REST + OAuth| API
    GH <-->|OAuth & Repo Cloning (MVP); Push Webhooks (Later)| API
    API <--> PG
    W <--> PG
    W --> OBJ
```

---

## Core Workflows

The following are the two planned core workflows.

### 1. Repository Onboarding Workflow

1. A developer starts by **pasting a repository URL or connecting through GitHub OAuth**.
2. The **Node.js REST API** creates a repository record and enqueues an initial onboarding job.
3. A **Background Worker** shallow-clones (or fetches history for) the repository in an ephemeral, sandboxed workspace.
4. **Understand-Anything** builds the architectural map, module dependency graph, and high-level onboarding guide.
5. **ColdCase** identifies repository hotspots (frequently changed or critical files), gathers linked commits, `git blame`, pull requests, and issues, and generates verified historical case files via the **Shared Model Service**.
6. Results are saved to the database/snapshot store, allowing new contributors to browse both *how the codebase is organized* and *why key files evolved* in one dashboard.

### 2. Exploring a File or Module Workflow

1. A user opens the **web dashboard** and selects a repository.
2. The dashboard shows the architecture graph, onboarding guides, hotspot list, and case files with evidence receipts.
3. The user opens a **file view** (or module view) to see the file's architectural position (what it depends on and what depends on it) next to its historical receipts.
4. Because the view joins the stored outputs of Understand-Anything and ColdCase, it renders directly from the database with no extra model calls.
5. The user can follow receipts back to the underlying commits, pull requests, and issues to understand why the file or module looks the way it does.

---

## Model Hosting & Adaptation Notes

The **Shared Model Service** is planned as a provider-abstraction layer so every module calls one internal interface rather than separate LLM SDKs. Its default configuration targets **free-tier hosted APIs** (Gemini, Groq, OpenRouter free models). **Local Ollama with a small model** is intended for development and privacy demos. **Ollama plus Llama on AWS EC2** is retained as a documented production option, not a build dependency, because GPU instances are not free.

### Required Adaptation for ColdCase

ColdCase currently relies on hosted cloud APIs (such as Groq and Gemini) for claim drafting and repository era summarization. Moving it onto the Shared Model Service will require:

- **Provider abstraction:** Replacing direct Groq/Gemini SDK calls in ColdCase with a unified client targeting the Shared Model Service.
- **Prompt & structured-output tuning:** Adjusting ColdCase's claim-generation and JSON formatting prompts so the chosen model reliably produces outputs that pass ColdCase's deterministic verification checks.
- **Context-window budgeting:** Adapting ColdCase's evidence-packing step to fit the effective context window and throughput limits of the chosen model.
- **Token budgeting & caching:** Capping prompt/response sizes and caching repetitive metadata and summaries to stay within free-tier quotas and rate limits.
- **Queue retries & backoff:** Handling rate-limit and transient provider errors with retries and exponential backoff in the job queue rather than failing jobs outright.

---

## Technology Stack

| Tier | Planned components | Free-tier technology |
| --- | --- | --- |
| Frontend | Next.js/React dashboard with repository list, architecture graph, onboarding guides, hotspot list, case files, evidence receipts, and file view | Vercel free tier |
| Backend | Node.js REST API, GitHub OAuth, job queue with background workers, Shared Model Service | Free-tier Node.js hosting; free-tier LLM APIs (Gemini, Groq, OpenRouter free models); local Ollama for development |
| Database | Users, repositories, jobs, architecture graphs, case files and evidence, cached GitHub metadata, large snapshots | PostgreSQL on Neon or Supabase free tier; object storage for large snapshots |

---

## Free-Resources Constraint

Trace Harbor is a solo college final-year project and is planned to be built entirely on free resources: free-tier hosting, free AI tool quotas, and free LLM API tiers. This constraint shapes the design: the Shared Model Service defaults to free-tier hosted APIs, generation is bounded by token budgeting and caching, jobs use queue retries with backoff, and Ollama plus Llama on AWS EC2 remains a documented production option only because GPU instances are not free.

---

## Scaling Strategy

Trace Harbor's workload splits naturally into **heavyweight batch indexing** (initial onboarding) and **lighter incremental or interactive work**:

- **Queue Separation:** Dedicated queues/priorities for onboarding jobs and smaller incremental jobs so large indexing runs do not block quick updates.
- **Incremental Updates (Later Phase):** After the initial onboarding run, `push` events from the planned GitHub App are intended to trigger incremental updates only for changed files and new commits rather than re-analyzing the entire repository.
- **Horizontal Worker Scaling:** Stateless background workers can scale out independently based on queue depth, while the Shared Model Service manages concurrency and request batching.
- **GitHub API Rate-Limit Management:** Caching fetched repository/issue/PR metadata locally and using conditional requests (ETags) to avoid exhausting free-tier GitHub rate limits.

---

## Security & Privacy

Because Trace Harbor processes source code and repository history, security is a core architectural requirement:

- **Least-Privilege GitHub Access:** The MVP uses GitHub OAuth scoped to repositories the user explicitly authorizes, and clones only those repositories.
- **Isolated Execution:** Background workers clone repositories into ephemeral, sandboxed workspaces that are planned to be wiped after job completion.
- **Model Data Handling:** Free-tier hosted APIs are the default, so source snippets sent for analysis leave the platform's infrastructure. Local Ollama with a small model is the development and privacy-demo option, and VPC-isolated Ollama plus Llama on AWS EC2 is the documented production option for keeping inference inside controlled infrastructure.
- **Later GitHub App Phase:** When `push` webhooks are added for incremental updates, incoming deliveries are planned to be authenticated with HMAC-SHA256 signature verification before any job is enqueued.
- **Tenant Isolation:** Logical separation per user/installation is planned and documented at the design level only; it is not part of the MVP build.

---

## Proposed Business Model

Trace Harbor is planned as an **open-core** platform (specific pricing and tier limits will be defined after MVP validation):

- **Community / Self-Hosted Tier:** Open-source core aimed at individual developers, students, and small teams who want to run the API, workers, and local Ollama models on their own infrastructure.
- **Hosted Team / Organization Tier (Planned):** A managed cloud offering providing hosted workers, managed model routing, persistent dashboards, and zero-setup GitHub OAuth onboarding.
- **Enterprise / VPC Deployment (Planned):** Dedicated or customer-VPC deployments with SSO, audit logging, stricter retention controls, and custom model-endpoint support.

---

## Project Scope & Path to Production

Trace Harbor is structured to be achievable as a **capstone/student engineering project** in roughly **3.5 months**, while maintaining a clean architectural path toward a production service. Because heavy coding is bounded by a limited-time Codex credit, the build-heavy MVP phase is scheduled early.

### Phase 0: Product Definition and Research

- **Goal:** Finalize the problem scope around structural blindness and historical amnesia.
- **Deliverables:** Review of Understand-Anything and ColdCase, feature shortlist, chosen free-tier services, and success criteria including ColdCase verification pass rate.

### Phase 1: Documentation Pack and System Architecture

- **Goal:** Lock down the 3-tier design before implementation.
- **Deliverables:** This README, architecture diagrams, data model, API contracts, job-queue design, model-provider design, and security/privacy notes.

### Phase 2: MVP Build — Full Vertical Slice

- **Goal:** Build the full vertical slice while the Codex credit is available: repository URL in, architecture map and case files out, shown in the dashboard.
- **Deliverables:**
  - Node.js REST API with GitHub OAuth and repository URL submission.
  - Job queue and background workers running Understand-Anything and ColdCase in ephemeral sandboxed workspaces.
  - Shared Model Service with provider abstraction, defaulting to free-tier hosted APIs.
  - PostgreSQL persistence for users, repositories, jobs, architecture graphs, case files, evidence, and cached GitHub metadata, plus object storage for large snapshots.
  - Next.js/React dashboard on Vercel with repository list, architecture graph view, onboarding guides, hotspot list, case files with evidence receipts, and the file view joining structural and historical data.

### Phase 3: Stabilization, Evaluation, Incremental Updates, and Free-Tier Deployment

- **Goal:** Make the vertical slice reliable within free-tier limits.
- **Deliverables:** Stabilization and bug fixing; evaluation of ColdCase's verification pass rate on the chosen model; incremental updates via a GitHub App with `push` webhooks (with HMAC-SHA256 verification); token budgeting, caching, and queue retries/backoff tuning; deployment on free-tier hosting.

### Phase 4: Hardening, Report, and Demo

- **Goal:** Close out the project with documentation and a reliable demonstration.
- **Deliverables:** Hardening and cleanup, final report, demo script and walkthrough, documented limitations, and design-only write-ups for future work.

### Designed and Documented Only (Not Built)

The following are planned to be designed and documented in this project, but not implemented:

- Multi-tenant isolation
- Autoscaling GPU nodes
- RBAC (role-based access control)
- Audit logging

---

## Acknowledgments

Trace Harbor builds directly on the ideas and foundations of two upstream projects:

- **Understand-Anything** — for codebase architecture mapping and developer onboarding workflows.
- **ColdCase** — for evidence-backed historical analysis, hotspot detection, and claim verification.
