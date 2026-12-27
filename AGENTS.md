# AGENTS_WEB_BUILD.md: How to Build the forensic-deepdive Web App

> `DESIGN.md` is the single source of truth for all visual tokens (colors, typography, spacing, radii, motion philosophy). If any conflict exists between `DESIGN.md` and another document, `DESIGN.md` wins.

---

## 1. What We Are Building

A hosted web app where a user pastes a GitHub repository URL, clicks **Analyze**, and explores the result in the browser: an architecture map, hot paths, git history ("archaeology"), a per-file explorer, and the generated AI brief. **The user never touches the CLI.** All analysis is started, watched, and read in the UI.

The analysis itself is done by the existing `forensic-deepdive` engine. **The web app does not reimplement analysis.** It runs the engine, stores the results, and presents them.

### 1.1 What the engine already produces (from its README)

| Output | Description |
|---|---|
| Knowledge graph | Nodes: File, Symbol, Module, Commit, Author, Endpoint, DbTable. Edges include DEFINES, IMPORTS, CALLS, EXTENDS, IMPLEMENTS, TOUCHED_BY_COMMIT, AUTHORED_BY, CO_CHANGES_WITH, HANDLES, CALLS_ENDPOINT, ROUTES_TO, INJECTS, PERSISTS_TO. **Every edge has a confidence tag** |
| Confidence taxonomy | `EXTRACTED` = deterministic fact. `INFERRED` = a heuristic resolved cleanly. `AMBIGUOUS` = several candidates, all shown, none guessed |
| Five markdown artifacts | `MAP.md`, `HOTPATHS.md`, `ARCHAEOLOGY.md`, `MENTAL_MODEL.md`, `AGENT_BRIEF.md` |
| `ARCHITECTURE.md` | A Mermaid system view of cross-boundary edges (a human validation surface, not one of the five) |
| MCP server | 9 tools: `impact`, `context`, `archaeology`, `flow`, `query`, `record_insight`, `recall_insights`, `visualize`, `trace` |
| Honest mode | Extraction works with **no LLM and no network** |

### 1.2 Non-goals (do not build unless the team decides otherwise)

- No LLM calls anywhere in the eight screens. The engine is zero-LLM and so are the screens. (An AI chat is a possible later feature; it is **not** in this design.)
- No private repositories in the first version (public GitHub URLs only).
- No editing of user repositories and no writing back to GitHub.
- No reimplementation of parsing, graph building, or git analysis inside the web app.
- No new analysis claims beyond what the engine outputs.

---

## 2. Decisions Made vs Assumptions to Confirm

### 2.1 Decided by the team

| # | Decision |
|---|---|
| D1 | Eight screens, in the order and behaviour described in section 8 |
| D2 | React Flow for the architecture map; **GSAP** for decorative animation |
| D3 | The status screen polls `GET /job/{id}` every **2 seconds** |
| D4 | Confidence (`EXTRACTED` / `INFERRED` / `AMBIGUOUS`) is shown on every relationship and claim |
| D5 | The web app is built to be useful to AI assistants ("Copy for Claude/Cursor") as well as humans |
| D6 | **Sign-in is GitHub OAuth.** After sign-in, the user sees their existing GitHub repositories and can either **select** one or **paste/clone** a repository URL. Sign-in has its own screen, outside the eight screens |
| D7 | **Frontend: React 19 + TypeScript + Vite + React Router (SPA).** No Next.js. Theme: dark only, per the updated `DESIGN.md` (2026-12-27) |
| D8 | **Simple monorepo layout:** `apps/web`, `apps/api`, `packages/contracts` (single documented layout, see §4.4) |

### 2.2 Proposed defaults (CONFIRM before coding)

| # | Assumption | Why |
|---|---|---|
| A1 | **Analysis runs on the server**, not in the browser. The polling design in D3 implies this | Running the Python engine, tree-sitter, an embedded graph database and git inside a browser is unproven. Treat that as a separate research spike, not part of this build |
| A2 | ~~React + TypeScript on Next.js~~ **Resolved — see D7:** React 19 + TypeScript + Vite + React Router (SPA) | No Next.js |
| A3 | Backend API: **Python (FastAPI)** | The engine is Python, so the job runner can call it directly. Confirm; Node would also work if the engine is only run as a subprocess |
| A4 | Database for the web app: **PostgreSQL** (users, jobs, read model) | Free tiers exist; confirm hosting |
| A5 | Cost target: **$0** (free tiers) unless the team says otherwise | Carries over from earlier practice; confirm |
| A6 | **Separate repository** that depends on the published `forensic-deepdive` package, until the maintainer says otherwise | Avoids disturbing upstream. Ask the maintainer (section 12) |
| A8 | Public repositories only; URL must be `https://github.com/<owner>/<repo>` (private repositories stay out of scope for v1, see D6 and open question 9) | Safety and scope |

---

## 3. Product Principles (every screen must honour these)

| # | Principle | In practice |
|---|---|---|
| P1 | **Confidence is the product.** The engine's differentiator is that it says how sure it is | Every edge, claim, rule and relationship shows its tag. Never merge tags into a single "score". Never show an `AMBIGUOUS` item as if it were fact |
| P2 | **Honest empty states** | If data does not exist, say so ("Not analyzed for history."). Never show blank panels, fake data, or placeholders that look real |
| P3 | **Do not overclaim** | The upstream project states it is an assisted-analysis tool. Copy must not promise correctness ("Understand any codebase in minutes" is the approved headline; do not add "perfect", "complete", "guaranteed") |
| P4 | **No black boxes** | The user always knows what is running, what finished, what failed |
| P5 | **One primary action per screen** | Landing: Analyze. Status: wait and watch. Dashboard: choose where to look |
| P6 | **Animation serves clarity** | GSAP decorates; it never hides or delays information, and it can be turned off (section 7.4) |
| P7 | **Data stays the engine's** | The UI displays what the engine produced; it does not recompute or "improve" it |

---

## 4. Architecture

### 4.1 Overview

```mermaid
flowchart LR
    U["Browser: Vite SPA (React 19)\nGSAP, React Flow"] -->|"POST analyze, GET job, GET read-model"| API["API (FastAPI)"]
    API --> Q["Job queue"]
    Q --> W["Worker"]
    W -->|"clone (public GitHub only)"| GH["GitHub"]
    W -->|"run the engine (CLI contract)"| ENG["forensic-deepdive engine"]
    ENG --> OUT[".deepdive/graph.lbug\ndocs/codebase/*.md\nshims"]
    W -->|"ETL after extract"| RM[("PostgreSQL read model\n+ stored markdown artifacts")]
    API --> RM
    RM --> U
```

### 4.2 Why a "read model"

The engine stores its graph as an embedded file inside each analysed repository. Free hosts delete local files on restart, and many users would need many such files. So after each extraction the worker **copies what the UI needs into the web app's database** (a "read model") and stores the markdown artifacts. The UI reads only from the read model, never directly from the engine files. *(Proposed design; record it as an architecture decision. VERIFY that the needed data can be exported; see section 5.)*

### 4.3 Integration rules with the engine

| ID | Rule |
|---|---|
| ENG-1 | **Use only the engine's public contract**: the `forensic` CLI, the MCP tools, the five artifacts, and documented Cypher queries through the `query` tool. **Do not import private modules** or depend on internal file layouts that the README does not promise |
| ENG-2 | **Pin the version**: `forensic-deepdive` at a specific released version (0.10.0 or newer) and `mcp<2`. The upstream README warns that versions 0.8.0 and 0.9.0 break with `mcp` 2.x |
| ENG-3 | If the contract is not enough for a screen, **propose a change upstream** (an issue or pull request following their rules), do not fork logic into the web app |
| ENG-4 | Run the engine **as a subprocess with a timeout**, capture its output, and treat any failure as a failed job with a clear message |
| ENG-5 | Never modify upstream code in this repository. Respect upstream's architectural invariants: the five-artifact contract, the `Endpoint` join node, and the confidence taxonomy |
| ENG-6 | Credit the upstream `forensic-deepdive` project in the app's About page and footer with a link. Do not add a root Apache-2.0 license or vendor upstream `LICENSE`/`NOTICE` files into this repository |
| ENG-7 | Engine runs only in the worker, never in the web request path |

### 4.4 Suggested repository layout (illustration)

```
trace-harbor/
  AGENTS.md                 # scope, engine and safety rules
  AGENTS_WEB_BUILD.md       # this file
  DESIGN.md                 # active dark design tokens (single source of truth)
  docs/
    DECISIONS.md            # decision log (what, why, date)
    # API spec, PRD, screen specs
  apps/
    web/                    # React 19 + Vite + TypeScript + React Router (SPA)
      src/
        routes/             # /, /jobs/:id, /repo/:id/(overview|map|hotpaths|archaeology|explorer|brief)
        components/         # ui (shadcn), evilcharts, graph, tables, confidence
        lib/                # api client, query hooks, formatters, animation helpers
        styles/             # Tailwind v4 theme tokens from DESIGN.md
    api/                    # FastAPI app, job runner, ETL, read-model queries
  packages/
    contracts/              # shared request/response schemas (single source of truth)
  fixtures/                 # tiny sample repositories and saved engine outputs for tests
```

---

## 5. Data the UI Needs (and what to VERIFY)

**Structured output first:** Prefer structured engine output (graph export / `query` tool JSON) over parsing Markdown wherever possible. Use Markdown only for the five human-readable artifacts (Screen 8) and as fallback. Do not write brittle regex parsers against `HOTPATHS.md` or `ARCHAEOLOGY.md` if structured data is available.

The UI depends on engine data. **Before building each screen, the agent must confirm the data exists** by running the engine on a fixture repository and inspecting the real output. If something does not exist, **remove or reshape the element** (principle P2). Do not invent data.

### 5.1 Read model (corrected by M-1, 2026-12-27)

Verified semantics and availability: see `docs/ENGINE_CONTRACT.md` and `docs/READ_MODEL.md`. M2 stores a validated atomic JSON snapshot; `packages/contracts/schema.json` defines the actual published fields. The table below retains the M-1 candidate inventory, including fields not exposed by the initial view. Structured export uses the user-approved private MCP subprocess exception in SEC-6.

| Entity | Verified / wrapper-owned fields and changes |
|---|---|
| Repo | Wrapper id, ownerUserId, URL, GitHub owner/name, branch, analyzed SHA/time and engine version. Branch/SHA come from worker clone metadata, not the artifacts. |
| Job | Wrapper lifecycle, observed steps, server timestamps, elapsed time, sanitized error. Internal engine phase state unavailable live. |
| Stats | supportedSourceFiles, sourceDefinitions, graphSymbolNodes (includes synthetic scopes), commitsInGraph, historyNonMergeCommits (artifact scope), languages with counts; inventory total/unsupported count separate. Never conflate these. |
| ConfidenceMix | EXTRACTED/INFERRED/AMBIGUOUS counts plus scope (all relationships vs incoming CALLS). UI derives percentages once; do not store redundant percentages. |
| Node | kind-discriminated business identity: File(path,language,role,loc,sha,last_modified); Symbol(node_id,qualified_name,kind,file_path,line_start,line_end,signature); Module plus documented Endpoint/DbTable variants only after fixtures verify them. Centrality and likelyEntryPoint unavailable in inspected structured data. Unknown line 0 is preserved, not asserted to be a reliable span. |
| Edge | Stable web from/to IDs, kind, confidence, evidence, via?, frequency?, endpoint?. Map engine offsets only within each snapshot; resolve endpoints to business keys before replacing a read model. |
| Hotpath | Symbol identity, filePath, distinctCallerCount, incoming CALLS confidence counts; optional language through File. Separate optional filePageRank, never present as a symbol score. |
| FileHistory | filePath, availability, analyzed window, totalCommits (file touches), authors with engine share_pct, file-scoped busFactor, co-change neighbors/sharedCommits, defectProximity and defectCommits, recentCommits. No global cluster or global bus factor. |
| Commit | sha, ISO date, message, optional display author resolved via AUTHORED_BY, filesTouchedCount. No email fields. |
| Author | displayName, engine commit count/share, measurement scope/source. No email or email-derived external identifier. Graph and Markdown grouping may differ. |
| Artifact | name, original Markdown text, wrapper capture timestamp, generated date if present, engine version, analyzed SHA, availability. The footer provides date precision, not an exact generation timestamp. |

### 5.2 Mapping from engine outputs to screens

| Screen | Source in the engine |
|---|---|
| 3 Overview stats | Counts of File, Symbol, Commit nodes; languages from files |
| 3 Confidence Mix | Group all edges by confidence tag |
| 3 and 5 Hotpaths | `HOTPATHS.md` and graph CALLS (distinct callers, incoming relationship confidence counts) |
| 4 Map | Graph nodes and edges; `visualize` tool and `ARCHITECTURE.md` as references for bounded views |
| 6 Archaeology | `ARCHAEOLOGY.md`; `archaeology` tool; Commit, Author, TOUCHED_BY_COMMIT, AUTHORED_BY, CO_CHANGES_WITH |
| 7 Explorer | `context` and `archaeology` tools; DEFINES, IMPORTS, dependents, commits per file |
| 8 AI Brief | `AGENT_BRIEF.md` and `MENTAL_MODEL.md` as generated |

### 5.3 VERIFY list (known gaps between the design and what the README promises)

| # | Design element | Question to answer from real output |
|---|---|---|
| V1 | Screen 2 stepper (clone, parse AST, read git history, build graph, generate reports) | Can the engine report which phase is active while running? The README mentions per-phase timings (`--timings`). If live phase reporting is not available, show the stepper without fake progress (see 9.3) |
| V2 | Screen 3 and 5 "Hotpaths ... module name" | The README describes HOTPATHS rows as **symbols** (for example `Logger`). Label the column with what the engine actually returns (Symbol or Module) |
| V3 | Screen 4 "entry points have a badge" | Does the graph or any tool mark entry points? If not, hide the badge instead of guessing |
| V4 | Screen 4 "sized by centrality" | Confirm centrality values are exported per node |
| V5 | Screen 6 "churn over time" | Confirm commits carry dates and files link to commits, so a time series can be built. If only totals exist, show a ranked bar chart, not a time chart |
| V6 | Screen 6 "bus factor" and "ownership bars" | Confirm the artifact or tool gives per-author percentages and a bus factor value; reuse the engine's number, do not recompute differently |
| V7 | Screen 6 "co-change clusters" | Confirm clusters exist as data (CO_CHANGES_WITH edges, grouped in the artifact) |
| V8 | Screen 7 "git history for this file" | Confirm per-file commit lists. Files outside the analysed history window need the honest empty state |
| V9 | Screen 8 "each rule shows a confidence tag" | `AGENT_BRIEF.md` is described with per-rule confidence tags; confirm the format so it can be parsed reliably, otherwise render the markdown as written |
| V10 | Re-analyze | Confirm that re-running the engine over an existing output directory is safe and converges (the README says it does) |
| V11 | Repository size and history limits | Find the engine options that limit repository size or number of commits; if none, enforce limits in the web app before running |
| V12 | Languages | The engine supports 9 languages (Python, C, Dart, Swift, TypeScript, JavaScript, Java, Go, Rust). Files in other languages must be shown honestly as unsupported, not as missing data |

---

## 6. API the UI Needs (proposed, except where marked decided)

All responses are JSON. All routes except sign-in require a session (D6). Errors use one shape: `{ "error": { "code": "...", "message": "...", "hint": "..." } }`.

| Method | Route | Purpose | Screens |
|---|---|---|---|
| POST | `/analyze` | Body `{ "url": "https://github.com/owner/repo" }`. Validates the URL, creates a repo and a job, returns `{ "jobId", "repoId" }` | 1 |
| GET | `/job/{id}` | **Decided.** Returns job state, step list, timestamps, elapsed time (computed on the server) and error | 2 |
| GET | `/jobs/recent` | Recent jobs of this user with repo name, status, time | 1 |
| GET | `/github/repos` | Lists the signed-in user's GitHub repositories (from GitHub OAuth) for selection, paginated | 1 |
| POST | `/repo/{id}/reanalyze` | Starts a new job for the same repository | 3 |
| GET | `/repo/{id}/summary` | Repo header, stats, confidence mix, top 5 hotpaths | 3 |
| GET | `/repo/{id}/graph` | Bounded graph: nodes and edges, filters by confidence and node count, search | 4 |
| GET | `/repo/{id}/node/{nodeId}` | Node detail: path, imports, dependents, confidence breakdown | 4, 7 |
| GET | `/repo/{id}/hotpaths` | Sorted table rows; paginated | 5 |
| GET | `/repo/{id}/hotpaths/{rowId}` | Drawer content: callers, callees, recent commits | 5 |
| GET | `/repo/{id}/archaeology` | Churn, authors, bus factor, co-change clusters, recent commits | 6 |
| GET | `/repo/{id}/files` | File tree (lazy loaded) | 7 |
| GET | `/repo/{id}/file?path=...` | One file: symbols, imports, dependents, history | 7 |
| GET | `/repo/{id}/artifacts` | Stored bundle manifest: reports, newly generated shims, capture provenance and omissions | 8 |
| GET | `/repo/{id}/artifacts/{name}` | Markdown artifact text with metadata | 8 |
| GET | `/repo/{id}/artifacts.zip` | Download all artifacts and shims | 8 |
| DELETE | `/repo/{id}` | Delete a repository and all its stored results | 3 (settings) |

Rules: list endpoints are paginated; graph endpoints are **bounded** (default at most 300 nodes) and say when results are truncated; large responses use compression and caching headers for finished analyses.

---

## 7. Frontend Build Rules

### 7.1 Stack and structure
- React 19 + TypeScript (strict), Vite SPA with React Router. Data fetching with a query library (for example TanStack Query); the server state lives there, not in a global store.
- Shared types or schemas for requests and responses live in one package (`packages/contracts`). The frontend never hand-writes response types that can drift.
- URL is state: the selected repo, tab, file path and filters live in the URL so pages are shareable and survive refresh.
- Components are small and named by purpose. A confidence badge, a stat card, a stepper and a data table are shared components used by every screen.

### 7.2 Design tokens

| Token | Use |
|---|---|
| Confidence colours | Preserved semantic evidence colors, separate from brand/action colors (see `DESIGN.md`): `EXTRACTED` Mint `#55db9c`, `INFERRED` Sunburst `#ffd731`, `AMBIGUOUS` Ember `#fb4903`. Never generic green/amber/red |
| **Not colour alone** | Every confidence indicator also has a text label and a shape or line pattern (solid, thinner solid, dotted) so colour-blind users can read it |
| Mono font | Module, file and symbol names |
| Spacing and radius | One scale, defined once, from `DESIGN.md` |
| Theme | Dark only, per the updated `DESIGN.md`. Pure black canvas, white/gray type and violet primary actions; no theme toggle. |
| Fonts | Bundle Inter locally for display and UI (the approved PPNeueMontreal substitute); 400-weight headlines, 200-weight 18px body copy. Do not rely on external font CDNs at runtime; the demo must work offline. |

### 7.3 Confidence components (the most reused parts)
- **ConfidenceBadge**: tag text plus colour plus icon.
- **ConfidenceMixBar**: horizontal stacked bar from counts, percentages in tooltips, accessible text equivalent ("78 percent extracted, 20 percent inferred, 2 percent ambiguous").
- **ConfidenceChips**: three small chips with counts (for example `4 EXTRACTED`, `1458 INFERRED`, `449 AMBIGUOUS`). Zero counts are shown as `0`, not hidden.
- All three take **counts from the API** and compute percentages in one shared helper so every screen agrees.

### 7.4 GSAP rules

| ID | Rule |
|---|---|
| ANI-1 | GSAP animates **decoration and transitions** only (plus the new bounded 3D particle brain rendered through Canvas 2D authorized in DESIGN.md): hero and cards fade-in with stagger, page slide/fade between screens 1 and 2, stat count-up, row stagger on load, node hover glow, section fade-in on Screen 8 |
| ANI-2 | **React Flow owns pan, zoom, layout and the viewport.** GSAP must never move nodes or the viewport. GSAP may animate a node's visual state (scale, glow) on focus or hover only |
| ANI-3 | **Respect `prefers-reduced-motion`**: with it on, skip the stagger, count-up and dash animation, and show final values immediately. Also provide an app-level "reduce motion" setting |
| ANI-4 | **No scroll-triggered animations** (performance, as decided for Hotpaths) |
| ANI-5 | Clean up: kill tweens and timelines when components unmount; use GSAP's React integration or context to scope animations |
| ANI-6 | Animation durations stay short (about 0.2 to 0.6 seconds, count-up up to 1 second) and never block interaction or delay data |
| ANI-7 | Do not animate hundreds of elements. Cap staggered DOM items (about 20 to 30), render the rest instantly. The isolated canvas constellation is the explicit decorative exception; pause it offscreen, hidden and under reduced motion |
| ANI-8 | The animated dash flow on `EXTRACTED` edges uses CSS or SVG dash offset (cheap) and is switched off above a node-count threshold (proposed 300 edges) and under reduced motion |

### 7.5 React Flow rules
- Use the library's layout hooks and a layout helper for positions (React Flow does not lay out nodes by itself). Compute layout **once per graph load**, off the main thread if large, and cache it.
- **Bounded graph (M4 verified)**: default 300 nodes, explicit 600/900-node UI views; API maximum 1,000 nodes and 2,000 edges. Show loaded/total counts and actual caps. Stored order is files first, then name, never claim highest centrality. Explain edge-only truncation even when all nodes fit.
- Custom node and edge components must be memoized. Keep uniform node sizes while structured centrality is unavailable (V4). Do not invent entry-point status (V3).
- Edge styling (colours from `DESIGN.md` / `AGENTS.md` §2): `EXTRACTED` Mint `#55db9c` solid with a subtle animated dash; `INFERRED` Sunburst `#ffd731` solid, thinner; `AMBIGUOUS` Ember `#fb4903` dotted. Legend always visible.
- Filters (hide `AMBIGUOUS`, file/symbol search) change what is rendered; they do **not** refetch or re-layout unless the data cap changes. Hide edges connected to search-hidden nodes. Entry-point filtering is absent until the engine exposes that metadata.
- Mini-map on for graphs above a threshold (proposed 50 nodes).
- Keyboard accessible: nodes focusable, Enter opens the detail panel, Escape closes it and restores trigger focus (search fallback for direct URLs). Node imports/calls and dependents/callers are independently paginated; confidence counts retain their full incident-code-edge scope.

### 7.6 Accessibility and quality
- WCAG AA contrast; focus rings; keyboard navigation for tabs, tables, drawers and the file tree; labels for charts with text alternatives.
- Responsive: usable on a laptop screen first; tablet acceptable; the Map screen shows a "best on a larger screen" note on small phones instead of breaking.

### 7.7 Performance budgets (proposed)
- Dashboard (Screen 3) visible content within 2 seconds on stored results.
- Tables with more than 200 rows are virtualized or paginated.
- The file tree loads children lazily.
- No single API response over about 1 MB for normal screens.

### 7.8 Copy rules
- Approved hero headline: **"Understand any codebase in minutes."**
- Feature cards: **Architecture Map**, **Verified History**, **Confidence Tiers**.
- Use plain, calm language. No hype words. Always explain the three tags in a tooltip or legend: *Extracted: found directly in the code or git history. Inferred: worked out by a reliable rule. Ambiguous: more than one possibility, all shown.*
- Footer and About: "Built on forensic-deepdive" with a link.

---

## 8. Screen Specifications

Each screen lists: purpose (the decided behaviour), data, states, animation, acceptance criteria. "Experience" lines are the team's intent and are used as acceptance tests.

### Screen 1: Landing / Analyze

| | |
|---|---|
| **Decided behaviour** | Left-aligned hero "Understand any codebase in minutes." paired with a rotating 3D particle brain. Large URL input with placeholder `https://github.com/user/repo` and a violet "Analyze Repository" button. Signed-in users can also pick from a list of their existing GitHub repositories to analyze (D6). Below, three borderless editorial sections (Architecture Map, Verified History, Confidence Tiers) separated by whitespace. If recent jobs exist, show them as borderless rows with repo name, status badge and timestamp |
| **Data** | `GET /jobs/recent`, `GET /github/repos` |
| **Interactions** | Submit with button or Enter. Client-side URL check (must be a github.com repository URL); server validates again. Selecting a GitHub repository starts the same Analyze action for that repo's URL. Clicking a recent job opens its status screen (if running) or its dashboard (if completed) |
| **States** | Empty (no recent jobs: show nothing, no placeholder cards); invalid URL (inline message under the input: "Enter a public GitHub repository URL like https://github.com/owner/repo"); submitting (button disabled with spinner); server error (inline error with retry) |
| **Animation** | Short hero/section chrome transitions (ANI-1, ANI-7); original particle constellation has a static reduced-motion fallback. No button glow |
| **Acceptance** | One obvious action. Pasting a valid URL and pressing Enter starts a job and navigates to Screen 2. Invalid URLs never create jobs. Page fully usable without animation. Recent jobs show correct status badges |
| **Experience** | Immediate trust, zero clutter, one action to start |

### Screen 2: Live Extraction Status

| | |
|---|---|
| **Decided behaviour** | After Analyze, transition (GSAP slide/fade) to a pipeline view. Stepper: 1 Cloning repository, 2 Parsing AST (tree-sitter), 3 Reading git history, 4 Building knowledge graph, 5 Generating reports. Active step has a subtle pulse, completed steps turn green. A progress bar and elapsed time are shown. The page polls `GET /job/{id}` every 2 seconds |
| **Data** | `GET /job/{id}` returns state, per-step state, `startedAt`, `elapsedSeconds`, error |
| **Rules** | **Never fake progress** (see 9.3). The bar shows completed steps out of total (step-based), not a smooth invented percentage. Elapsed time comes from the server clock. Polling stops on a terminal state; slow to 10 seconds while the tab is hidden; show "Reconnecting..." after repeated network failures but keep trying. On completion, auto-navigate to Screen 3 after a short delay (with a visible "View results" button) |
| **States** | Queued ("Waiting for a free worker"); running (stepper); failed (step marked failed with a plain-language reason and a Retry button, plus a link to start over); cancelled; very long runs (a note after a configurable time: "Large repositories can take several minutes") |
| **Animation** | Slide/fade into the page; pulse on the active step (CSS, off under reduced motion); step turns green with a quick check animation |
| **Acceptance** | The user can always tell which step is active, what finished, and how long it has run. A failed job shows what failed. Reloading the page resumes the same view from server state |
| **Experience** | Transparent, alive, no "black box waiting" |

### Screen 3: Overview Dashboard

| | |
|---|---|
| **Decided behaviour** | Top bar: repo name, branch, commit count, language pills, "Re-analyze" button. Stats row with GSAP count-up: Files, Symbols, Commits, Languages. **Confidence Mix card**: a horizontal stacked bar of the share of `EXTRACTED` / `INFERRED` / `AMBIGUOUS` (the hero metric). Top Hotpaths preview: top 5 with confidence mix badges. Navigation tabs: Map, Hotpaths, Archaeology, Explorer, AI Brief |
| **Data** | `GET /repo/{id}/summary` |
| **States** | Loading (skeletons); analysis partial or old (banner showing analysed commit and date); no hotpaths (honest message) |
| **Animation** | Count-up on numbers (ANI-6), skipped under reduced motion; cards fade in |
| **Acceptance** | The confidence mix is visible without scrolling. Numbers match the engine (a test compares them to a fixture's known counts). Re-analyze starts a new job and goes to Screen 2. The tab bar is present on every repo screen |
| **Experience** | In 3 seconds the user understands the size, health and reliability of the analysis |

### Screen 4: Architecture Map (React Flow)

| | |
|---|---|
| **Decided behaviour — corrected from verified output** | Large interactive canvas with uniformly sized exported File/Symbol/Module nodes; no centrality or entry-point claims (V3/V4). Confidence-coloured edges use Mint `#55db9c`, Sunburst `#ffd731`, Ember `#fb4903`, with reducible extracted dash flow. A toolbar filters ambiguous edges and searches loaded file/symbol names. The right drawer shows path, independently paginated imports/calls and dependents/callers, and full incident-code-edge confidence. GSAP highlights the node label only; React Flow owns pan, zoom and layout. Mini-map above 50 loaded nodes. Dark styling follows DESIGN.md |
| **Data** | `GET /repo/{id}/graph`, `GET /repo/{id}/node/{nodeId}` |
| **States** | Loading; retryable fetch/layout errors; no exported nodes; nodes with no relationships; bounded/truncated view with explicit load controls/cap explanation; search with no result and clear action; detail loading/error/empty lists. A selected node outside the visible subset is identified honestly |
| **Rules** | Bounded graph (7.5). Legend always visible. Hiding `AMBIGUOUS` must **say so** ("12 ambiguous edges hidden") so the user knows what is not shown (P1, P2). Entry-point badge only if V3 is confirmed |
| **Acceptance** | Pan, zoom and selection stay smooth at the default node cap. Toggling `AMBIGUOUS` hides exactly those edges and updates the count. Clicking a node opens the detail panel with correct imports and dependents (checked against a fixture). Keyboard works. Under reduced motion no dashes animate |
| **Experience** | Feels like exploring a living system. The user can hide uncertain edges and see only verified architecture |

### Screen 5: Hotpaths (M5 verified contract)

| | |
|---|---|
| **Behaviour** | Table of **symbols**, file path, distinct caller count, incoming CALLS confidence counts (all three, including zeros), and language. No centrality/PageRank score is exported for these symbols. A lazy side drawer shows actual CALLS callers/callees and containing-file commits. |
| **Data** | `GET /repo/{id}/hotpaths`, `GET /repo/{id}/hotpaths/{rowId}`; stored read model only. |
| **Rules** | Default sort: distinct callers descending. Other sorts: each confidence count; filter by language. Table pages contain 25 rows. Drawer lists page independently (UI 20, API default 40/max 100), with total counts and complete symbol identity. URL preserves filters, selection and pages. |
| **States** | Loading, empty/filter-empty, request error with retry, drawer loading/error, missing/limited file history. Explain that commits touch the containing file, not necessarily this symbol. |
| **Acceptance** | Counts and relationships match the saved engine fixture. A 1,000-row table stays paginated. Escape closes the drawer and restores its trigger (sort control for a direct URL). GSAP staggers at most the current 25 rows and skips reduced motion; never animate on scroll. |

### Screen 6: Archaeology (M5 verified contract)

| | |
|---|---|
| **Behaviour** | Ranked EvilCharts bar chart of the top ten covered files by engine-reported commit touches. Exact paths/counts have an accessible table. Show actual co-change **pairs** and recent commits. No invented clusters, changed-line counts, complete time series, global ownership percentages or global bus factor. |
| **Data** | `GET /repo/{id}/archaeology`; `fileHistoryCoverage`, `commitTotal`, `commitsTruncated`, plus Repo `historyLimitKind`. |
| **Rules** | State clone depth as a clone setting, saved fixture commit scope explicitly, and unknown legacy scope honestly. Show queried/total file coverage and stored recent-list limits. Ownership percentages and bus factor are engine-provided **per-file** values in Explorer. Untagged aggregate/commit metadata gets a provenance statement, never a fabricated confidence badge. Actual co-change edges keep their confidence tags. Never show author emails. |
| **States** | Loading, error/retry, unavailable history, missing file-touch totals despite graph history, partial coverage, missing legacy completeness metadata. |
| **Acceptance** | Exact fixture counts, chart text alternative, actual pair paths, scope/coverage labels and paginated lists (20 items) verified. Do not infer an exact analyzed commit count from shallow clone depth. |

### Screen 7: File / Symbol Explorer (M5 verified contract)

| | |
|---|---|
| **Behaviour** | Lazy collapsible keyboard file tree; shareable selected path. Show graph symbols including synthetic scopes, actual outgoing DEFINES confidence, incoming/outgoing cross-file relationships, per-file history and graph co-change neighbors. |
| **Data** | `GET /repo/{id}/files?parent=...`, `GET /repo/{id}/file?path=...`. Optional `definitions` is projected from stored edges, not guessed from the symbol list. |
| **States** | Loading, error/retry, empty tree/symbols/relationships. No File node means unsupported, ignored or outside parser coverage; it does not prove an unsupported language. Missing definition evidence says "Definition confidence unavailable". History `not_exported` says "Not analyzed for history."; `no_history_in_window` says no file touches were found in the analyzed window. |
| **Rules** | Unknown line zero remains unknown. Per-file ownership/bus factor retain engine scope and values. Graph co-change neighbors remain visible even without per-file history export. Lists render bounded pages (40 symbols/relationships, 20 history/neighbor items) with URL state. |
| **Acceptance** | Lazy tree arrows, Home/End, Enter/Space, selection/reload and focus work. Definitions and relationships match real stored edges, each with confidence. Fixture file ownership, history availability, missing-parser wording, large lists and responsive accessibility are verified. |

### Screen 8: AI Brief / Mental Model

| | |
|---|---|
| **Decided behaviour** | Renders `AGENT_BRIEF.md` and `MENTAL_MODEL.md` as clean formatted cards. Each rule or claim shows its confidence tag. A "Copy for Claude/Cursor" button. GSAP fade-in for sections |
| **Data** | `GET /repo/{id}/artifacts/AGENT_BRIEF`, `.../MENTAL_MODEL`; `artifacts.zip` |
| **Rules** | Render markdown **safely**: no raw HTML, no scripts, links open with `rel="noopener noreferrer"`. If the confidence format cannot be parsed (V9), render the markdown as written rather than guessing tags. "Copy" copies the **original** `AGENT_BRIEF.md` text (it is designed as a drop-in `CLAUDE.md`), shows a confirmation, and works with keyboard. Offer download of all artifacts and the generated shims. Remind users that generated files should be reviewed before committing them to their repository |
| **States** | Loading; artifact missing (honest message); copy failed (fallback to selecting the text) |
| **Acceptance** | Copied text equals the stored artifact byte for byte. Tags are visible per rule where the engine provides them. Page is readable without animation |
| **Experience** | The user can hand this to an AI assistant instantly |

---

## 9. Backend and Job Runner Rules

### 9.1 Job lifecycle

`queued` → `running` → `completed`, or `failed` or `cancelled`. Each job has the five steps of Screen 2, each `pending`, `active`, `done` or `failed`. Jobs are stored in the database so any server restart can be recovered (mark stale running jobs as failed or retry safely).

### 9.2 Limits and safety (public repositories from strangers)

| ID | Rule |
|---|---|
| SEC-1 | Accept only `https://github.com/<owner>/<repo>` URLs (letters, digits, dash, underscore, dot). Reject everything else. No other hosts, no `file:` or `ssh:` |
| SEC-2 | **Never execute code from the repository.** The engine analyses statically; the web app must not run build scripts, tests or hooks |
| SEC-3 | Run the worker as an **unprivileged process** in a temporary directory, with limits on CPU time, memory, disk and total wall-clock time (configurable). Delete the working directory after the job |
| SEC-4 | **Size limits** before and during clone (repository size, number of files, number of commits analysed). Show a clear message when a limit applies (V11). Clone with bounded depth (e.g., `--depth 1` or configurable), disable submodules, ignore hooks, run with a timeout, and reject repositories with unsafe symlinks or excessive size |
| SEC-5 | Per-user limits: one active job per user, a daily job cap, and request rate limits |
| SEC-6 | User exception (2026-12-27): the isolated worker may invoke public MCP tools over a private subprocess pipe after extraction, then stop the server. Never expose MCP over HTTP or execute generated shims. |
| SEC-7 | Isolate users' data: every query is filtered by the owner; tests cover cross-user access |
| SEC-8 | Escape and sanitize everything shown from repositories (file names, commit messages, authors, markdown). Treat repository text as untrusted |
| SEC-9 | Store no secrets in the repository; configuration through environment variables; `.env.example` with empty values |
| SEC-10 | Provide **delete** for a repository and for the user's account, removing all stored results |
| SEC-11 | Do not show or store author email addresses in the web app |
| SEC-12 | Log job events and errors **without** repository content |

### 9.3 Progress honesty (Screen 2)
- Map engine phases to the five steps only through **documented** output (V1). If the engine cannot report live phases, run the stepper in a "working" mode (elapsed time, all steps pending until the end) rather than guessing which phase is active.
- Step completion times are recorded server-side and shown afterwards.
- Never show a percentage that is not derived from completed steps.

### 9.4 ETL (after a successful extraction)
1. Verify the output exists (graph file, five artifacts).
2. Export what the UI needs (section 5.1) into the read model in one transaction.
3. Store artifacts (markdown) with their generation time and engine version.
4. Mark the job `completed` only after the ETL succeeds. A failed ETL is a failed job.
5. Keep raw engine output only as long as needed; the read model is the long-term copy.

### 9.5 Re-analyze
Re-analysis runs the engine again, replaces the read model for that repository atomically (the old results stay visible until the new ones are ready), and updates "analysed at" and the commit shown.

---

## 10. Build Order

Build a **vertical slice first**: one repository, from URL to dashboard, then add screens.

| Milestone | Scope | Done when |
|---|---|---|
| M-1. Verify Engine Contract | Run `forensic extract` on a tiny fixture repository; dump real output; inspect actual structure of `MAP.md`, `HOTPATHS.md`, `ARCHAEOLOGY.md`, `MENTAL_MODEL.md`, `AGENT_BRIEF.md` and the graph export; fill in or correct §5.1 read-model fields and answer every V-item in §5.3. **Do not start UI or ETL until this is done.** | Real output inspected; every V-item in §5.3 answered; §5.1 corrected; fixture outputs saved |
| M0. Foundations | Repository skeleton, contracts package, CI (lint, type check, tests), fixtures, design tokens, confidence components with tests | CI green; confidence components render all three tags with colour, label and pattern |
| M1. Engine runner | Worker that runs the engine on a fixture and stores outputs; job table; `POST /analyze`, `GET /job/{id}` | A job runs end to end on a fixture; failures are reported cleanly |
| M2. Read model and ETL | Export graph, stats, hotpaths, history, artifacts into the database; `GET /repo/{id}/summary` | Summary numbers equal the fixture's known values |
| M3. Screens 1, 2, 3 | Landing, status, overview, with real polling and the confidence mix | A user can paste a URL and reach a correct dashboard |
| M4. Screen 4 | Bounded graph API, React Flow map, filters, detail panel | Map is smooth at the default cap; toggling ambiguity works |
| M5. Screens 5, 6, 7 | Hotpaths, archaeology, explorer | Data equals engine output; honest empty states in place |
| M6. Screen 8 | Artifacts viewer, copy, download | Copied text equals the artifact |
| M7. Hardening | Limits, sandbox, auth, rate limits, delete, accessibility pass, performance pass, About and attribution | Security and accessibility checklists pass |
| M8. Upstream | Open issues or pull requests for any engine changes the web app needs | Tracked with the maintainer |

---

## 11. Testing and Definition of Done

### 11.1 Testing rules
- **Fixture repositories**: a tiny repository with known counts (files, symbols, commits, edges per confidence), plus saved engine outputs, so tests never need the network or a live clone.
- **Contract tests** for every API route (schemas shared with the frontend).
- **ETL tests**: engine output in, read model out; compare counts to known values.
- **Component tests** for confidence components and tables; **end-to-end tests** for the main journey (paste URL, watch status, view dashboard, open map, open a file).
- **Accessibility checks** on each screen (keyboard path, contrast, labels, reduced motion).
- **Security tests**: URL validation cases, cross-user access, markdown sanitization with hostile input, limits enforced.
- **Visual honesty test**: for each screen, a test asserts that confidence badges are present wherever relationships or claims are shown.

### 11.2 Definition of done (every task)
1. Behaviour matches the screen spec and the acceptance criteria above.
2. Tests added and passing; lint and type checks pass.
3. Every relationship or claim shown has its confidence badge (P1).
4. Loading, empty, and error states exist and are honest (P2).
5. Works with reduced motion and with the keyboard.
6. No data is invented; anything unverified in section 5.3 was checked or removed.
7. No secrets, no repository content in logs, no author emails shown.
8. Docs updated (API contract, `docs/DECISIONS.md`, screen spec if behaviour changed).

---

## 12. Working Rules for Agents

**Do**
- Read `AGENTS.md`, this file, and the task file before starting.
- Run the engine on a fixture and look at real output before building any screen (section 5.3).
- Keep changes small, one screen or one route per task, with tests.
- Ask the team when a spec is unclear or two documents disagree.
- Invoke the installed skills at the triggers in §3 "How to use the installed skills": `build-awwwards-quality-sites` before UI work, `improve-codebase-architecture` at milestones / large changes, `code-review` before every non-trivial commit or PR.
- Record decisions in `docs/DECISIONS.md` (what, why, date) — the single decision log path.
- Follow upstream's own contribution rules when proposing engine changes (their README points to `CONTRIBUTING.md`, `CLAUDE.md`, `DECISIONS.md` and `PROGRESS.md`; read them first).

**Do not**
- Reimplement analysis, or "improve" engine numbers in the UI.
- Hide, round away, or merge confidence information.
- Add LLM calls, analytics, or third-party scripts without a team decision.
- Add paid services or put secrets in code.
- Animate the React Flow viewport with GSAP, or add scroll-triggered animations.
- Execute code from analysed repositories.
- Edit upstream engine code in this repository.

### Milestone commits (user decision, 2026-12-27)

- `main` is the active platform branch; the old prelaunch is retired.
- Complete only the requested milestone using one agent. After its required checks and Standards/Spec review pass, update the decision/status/report documents and create one milestone commit before reporting completion.
- Include the milestone ID and concrete outcome in the commit message. Keep unrelated user files, local secrets, runtime data, build outputs and the upstream reference clone out of the commit.
- Do not fabricate separate historical milestone commits for work that was already accumulated together. The existing platform through M5 is one baseline checkpoint; the one-commit-per-milestone rule applies going forward.

### 12.1 Task template for the team to hand to agents

```
Task: <short name>
Screen / area: <e.g. Screen 5 Hotpaths>
Read first: AGENTS.md, AGENTS_WEB_BUILD.md sections <n>, <screen spec>
Goal: <one sentence>
Data needed (verify first): <V-numbers from section 5.3>
Deliverables: <routes, components, tests>
Acceptance criteria: <copy from the screen spec>
Out of scope: <list>
```

---

## 13. Open Questions for the Team

| # | Question | Needed by |
|---|---|---|
| 1 | Server-side analysis (A1) or a browser-side research spike? | Before M1 |
| 2 | ~~Sign-in method (A7): GitHub OAuth, or anonymous sessions for the first version?~~ **Resolved — GitHub OAuth (D6)** | Done |
| 3 | Backend language and framework (A3) and hosting plan (A4, A5, with free-tier limits for running the engine) | Before M1 |
| 4 | Separate repository or inside upstream (A6)? Has the maintainer been contacted? | Before M0 |
| 5 | Are rows in Hotpaths symbols or modules (V2)? | Before M5 |
| 6 | Maximum repository size and history depth supported at launch (V11)? | Before M1 |
| 7 | Is an AI chat over the engine's tools wanted later? (It would need user-supplied model keys; it is out of scope now.) | After M6 |
| 8 | Product name and domain | Before launch |
| 9 | Any private repository support later? (Needs a separate privacy and security design) | After launch |
