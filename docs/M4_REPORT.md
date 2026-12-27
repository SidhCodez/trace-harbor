# M4 — Architecture Map

Date: 2026-12-27. One agent; M4 only. Acceptance complete. M-1 through M4 are now verified: 6 of 10 milestones. No commit, external publication or upstream modification.

## Delivered behavior

- Bounded React Flow canvas: 300 nodes by default, explicit 600/900-node views, loaded/full counts and honest truncation. The API accepts at most 1,000 nodes and 2,000 edges; normal responses retain the existing 1 MiB guard. Edge-only truncation points to paginated node details instead of offering an ineffective node-load action.
- Local case-insensitive file/symbol search and ambiguity filtering. Hidden nodes also hide incident edges. Filters preserve positions and avoid graph requests/layout work. The URL retains filters, selection, node limit and detail pages.
- Correct detail labels: **Imports & calls** and **Dependents & callers**. Each list pages independently (40 rows in the UI; API maximum 100), with kinds and confidence badges. Confidence counts cover all stored incident code relationships, not just the visible page or canvas filter.
- Keyboard-operable node buttons, Enter to inspect, Escape/close to dismiss. Focus returns to the node trigger, with a search fallback for direct URLs. The drawer's Tailwind individual translation is explicitly reset so its close control stays inside the viewport. Headings use the current design's weight 400.
- One cancellable Dagre worker per uncached geometry. TanStack Query owns reuse. Worker failure/timeout can retry, and navigation terminates pending work. Memoized node/edge components; React Flow exclusively owns positions and viewport. GSAP changes label color only. Extracted edge dashes stop under system/app reduced motion and above 300 loaded edges.
- Loading, fetch/layout failure, empty/disconnected graph, absent selected node, filtered-empty, truncated and partial-coverage states. The confidence legend stays inside the canvas while panning. A phone-size hint links to Explorer; the drawer remains scrollable and usable at 320px.

## Evidence and data honesty

The saved engine fixture projects **7 code nodes** (2 File, 5 Symbol) and **7 code relationships** (5 DEFINES, 1 CALLS, 1 CO_CHANGES_WITH): **6 EXTRACTED, 1 INFERRED, 0 AMBIGUOUS**. The global overview's 17 relationships also include history and must not be presented as the map's edge count. The main function calls `src/helpers.py::greet` with EXTRACTED confidence; its two incident relationships are EXTRACTED.

`fixtures/web/graph.json` and `nodes.json` are projections of the existing real engine fixture. All seven node responses and the entire graph were compared exactly through the running HTTP API. Synthetic ambiguous alternatives, a 620-node tree and large relationship lists exist only inside tests, clearly labeled; the demo still has zero ambiguous edges.

A separate actual installed-engine check passed: public extraction and private public-MCP export of a disposable two-commit Python repository, 1 file / 2 definitions / 3 graph symbols / 2 commits / 8 EXTRACTED relationships. The operator's engine registry remained byte-identical. This verifies the engine seam without claiming that a synthetic stress graph came from the engine.

V3/V4 remain unavailable: no structured entry-point flag or centrality value. Nodes stay uniform, sorted files first and then by name. No guessed badges, centrality ranking or entry-point filter. Endpoint/DbTable and all-language coverage are not established by the Python fixture.

## Validation

- Backend: **79 offline tests passed**, 1 installed-engine test deselected; Ruff and strict mypy (11 source files) passed. The separately selected real-engine test passed in 146.81 seconds.
- Frontend: `npm run check` passed — generated-contract drift, lint, strict types including browser tests, **43 unit tests**, production build.
- Browser regression: **28/28 passed** (hero, M3 and M4). After the final fit-view correction, all **9 M4 tests passed again**, including explicit desktop/phone node-margin checks and visible close-button/focus checks. Final lint, strict types and production build passed again. No unrelated tests were repeated after that map-only correction.
- Real local HTTP: graph and all node details matched saved fixtures; cap/page validation and cross-account access checks passed. Both temporary accounts deleted.
- Actual API + Chromium: stored evidence, keyboard focus, URL search persistence, desktop and phone drawer verified with no page errors. The phone resize check explicitly used the native Fit View control; search preserves the existing viewport by design. Temporary browser account deleted.
- Axe WCAG 2/2.1 AA scans of map and drawer passed at 320/1366px. Desktop and phone screenshots inspected. These are browser/responsive checks, not physical Android-device testing.
- Initial isolated 300-node pan sample: median frame gap **16.7ms**, p95 **33.4ms** over 44 intervals. This is local headless-Chromium evidence, not a general device-performance guarantee. Pan, zoom and minimap interactions, 600-node expansion and the 900-node request cap were exercised.

Local artifacts: `.local/m4/` contains actual-browser captures, check logs and HTTP verification; `.local/browser-report/` holds the latest regression report. These generated files are ignored by Git. No remote CI, Firefox/WebKit or production benchmark is claimed.

## Skills and review

Applied the installed `build-awwwards-quality-sites`, `improve-codebase-architecture` and `code-review` skills. The user's single-agent instruction overrides delegation. No skills/plugins or UI dependencies were installed. The design contract wins over incompatible smooth-scroll, WebGL, extra icon-library and ornamental-panel recommendations. Existing local Inter, Lucide, React Flow, GSAP and the original hero remain intact. No new imagery is required for a real-data map.

Architecture survey was limited to the web wrapper. Report: `/tmp/architecture-review-m4-20261227-154009.html` (opened locally). Chosen candidates: consolidate worker lifecycle behind one layout adapter/cache and bound node inspection behind independent pages. Deferred global state, server search, new libraries and database redesign. Missing companion skills remain unavailable; the offline HTML report uses inline styles rather than CDN dependencies.

Review baseline: HEAD `70bb255bfc8d47544617983d9025b4c8116fdd2c`, plus the pre-M4 copies under `.local/m4-before/`, because the application is still mostly untracked. Root AGENTS.md, DESIGN.md, ENGINE_CONTRACT.md and the verified Screen 4 specification provide standards/spec evidence. Unrelated tracked deletions and the upstream working tree were preserved.

### Standards

Resolved worker cleanup/cache duplication, unbounded node-detail lists, focus restoration, drawer positioning and heading weight. Owners are checked before cache validation or node lookup. Repo text remains escaped; no private engine imports or repo execution introduced. Final visual review identified the installed React Flow version's pixel-padding semantics; explicit margins now preserve node bounds and were verified at 320/1366px. **0 unresolved M4-blocking Standards findings.**

### Spec

Resolved search leaving dangling visible edges, calls mislabeled as imports, inaccurate truncation controls and missing explicit relationship-count scope. Verified local filters do not fetch/re-layout, confidence counts retain zeros, native pan/zoom works, and reduced motion suppresses dashes. No fabricated V3/V4 metadata. **0 unresolved M4-blocking Spec findings.**

## Remaining limits / M5 handoff

Existing build warnings remain: entry chunk about 504 kB and a dependency's `use no memo` directive. Bundle optimization, production isolation, PostgreSQL/OAuth and wider browser/device coverage remain M7. SQLite/local development continues; no database migration is needed for M4 response projections.

Next selected milestone is **M5 only when requested**: review Hotpaths, Archaeology and Explorer against stored evidence; fix defined-symbol confidence and remaining drawer focus; consume history coverage/limit-kind metadata and correct unsupported-language wording. M6–M8 are not started or accepted by this task.

## Local handoff

The web app is running at http://127.0.0.1:5173 with the updated API at 127.0.0.1:8000. Choose **Sign in → Continue locally → Explore the saved example → Architecture Map**, or open an existing analyzed repository. The saved example requires no clone. API restart preserved existing SQLite data/session configuration. The dark 3D-brain hero remains available on the landing page.
