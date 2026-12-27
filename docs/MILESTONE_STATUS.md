# Milestone status and working mode

Updated 2026-12-27 after M6 acceptance. Single-agent mode continues.

## Working mode

Use one agent only, including reviews. Do not spawn or resume sub-agents. Work on one explicitly selected milestone per task, verify its acceptance criteria, report remaining gaps, then stop. User preference overrides any installed skill's delegation requirement. Do not interpret existing implementation of later milestones as authorization to continue those milestones in the next task.

## Commit policy

`main` is the active platform branch. The accumulated work through M5 is committed as one baseline checkpoint. From M6 onward, finish each requested milestone, run its checks and single-agent review, update its report/decision/status records, then create one milestone commit before handing it back. Unrelated working files and local runtime data stay outside commits. Milestone scope remains one task at a time.

## Acceptance status

“Signed off” means the milestone's complete acceptance path has been checked, not merely that code exists or a component suite passed.

| Milestone | Status | Evidence / remaining work |
|---|---|---|
| M-1 Engine contract | Signed off | Actual engine outputs inspected; V1–V12 answered, fixtures captured, read model corrected. |
| M0 Foundations | Signed off | Foundation checks passed in prior task; fonts, tokens, primitives, confidence components, contracts and CI provided. |
| M1 Engine runner | Signed off | Actual local HTTP → durable job → GitHub clone → real engine → private MCP → stored results passed. Live clone failure, owner isolation, cleanup, restart recovery and invalid-output handling verified. See M1_REPORT.md. |
| M2 Read model / ETL | Signed off | Fixture counts/entities and all artifact bytes match through the running HTTP API. Atomic replacement, rollback, restart persistence and real-engine limited-list totals verified. See M2_REPORT.md. |
| M3 Landing/status/overview | Signed off | Shared URL admission, honest three-stage polling, visible confidence and corrected scope labels verified. 16 offline browser tests plus a real clone → overview → re-analysis browser journey passed. See M3_REPORT.md. |
| M4 Architecture map | Signed off | Bounded graph, cancellable cached worker layout, exact local filters, paginated details, keyboard/focus, 300-node pan/zoom, responsive fit and reduced motion verified. Real HTTP fixture comparison and real-engine integration passed. See M4_REPORT.md. |
| M5 Hotpaths/history/explorer | Signed off | Actual definition confidence, bounded table/drawer lists, history scope/coverage, honest missing states, lazy keyboard tree and responsive accessibility verified. BrowserSkill in Brave compared eight live API projections to saved evidence and tested blocked-request recovery. See M5_REPORT.md. |
| M6 AI brief | Signed off | GFM tables, explicit confidence tags, exact original-text copy/fallback, safe generated-shim bundle, capture provenance and honest states verified. 109 backend, 47 unit and 50 browser checks passed; Brave download cancellation is disclosed separately. See M6_REPORT.md. |
| M7 Hardening | Partial | Ownership, rate/daily limits, cleanup and subprocess tests pass. OAuth and PostgreSQL external verification, real browser accessibility, production hard memory ceiling and final security review remain. |
| M8 Upstream | Draft only | Local export/progress proposal exists; no upstream issue/PR submitted. |

**Fully signed off: 8 of 10 (M-1, M0, M1, M2, M3, M4, M5, M6).** M7 and M8 remain.

## Design update before M4

The Dala-inspired dark visual contract supersedes Slush. Existing screens share black surfaces, local Inter and violet primary actions. The hero contains original rotating 3D brain geometry rendered as colored triangular particles, with reduced-motion and local-image fallbacks. No M4 functionality or acceptance was completed in this design task. See [DESIGN_MIGRATION_REPORT.md](DESIGN_MIGRATION_REPORT.md).

## Latest verification evidence

- M6: 109 backend offline checks, Ruff/strict mypy, 47 frontend unit tests, contracts/lint/types/build and all 50 browser regressions passed. Live API checks verify every report/shim byte and owner isolation. BrowserSkill inspected the actual Brave UI; its final download was canceled and the task stopped, so no successful Brave bundle download is claimed. See M6_REPORT.md.

- M5: 91 backend offline tests, Ruff/strict mypy, 43 frontend unit tests, contracts/lint/types/build and all 42 browser regressions passed. BrowserSkill CLI/extension 0.7.1 in Brave verified actual local API/UI behavior, eight exact fixture response comparisons, focus/keyboard and 390px layout. A controlled blocked GET recovered on retry; no unexpected console errors. Test account and session cleaned up. See M5_REPORT.md. No remote CI claimed.

- M4: 79 backend offline tests, one separately selected real-engine integration, Ruff/strict mypy, 43 frontend unit tests, contracts/lint/types/build and all 28 browser regressions passed. The final map margin correction passed all 9 M4 checks again. Real HTTP graph/all node responses matched saved evidence; actual API/browser keyboard and drawer journey passed. No remote CI claimed. See M4_REPORT.md.

- Dark design migration: 43 unit tests and 19 Chromium browser tests passed, with local lint/types/contracts/build checks. Reduced-motion, rotating-brain rendering lifecycle and local-image fallback verified; M3 responsive/axe acceptance remains green. See DESIGN_MIGRATION_REPORT.md.

- M3: 43 frontend unit tests, contract drift, lint/types (including browser code), production build, 16 offline Chromium tests and one real GitHub browser journey passed. Final offline/reconnect and reduced-motion refinements were checked again. Axe reported no violations in the checked M3 views; desktop/phone screenshots inspected.
- M3: 70 backend offline checks, Ruff and strict mypy passed. GitHub Actions now includes offline browser acceptance; no remote run is claimed.

- M2: 71 backend checks passed, including one real-engine integration. Default suite now selects 70 offline checks; extraction is explicitly selected with `-m engine`. Actual two-commit graph exported with a one-commit list preserved the total correctly.
- M2: `npm run check` passed (20 frontend tests, lint, types, build and contract drift). `npm run smoke:m2` passed against the running API; all six saved artifact files matched both JSON and ZIP bytes. Test accounts were deleted.
- M1 single-agent verification: 58 backend tests passed; Ruff, strict mypy and generated-contract drift check passed. Real HTTP success/failure smoke passed after the final runner changes.
- Subprocesses use disposable homes; the user's engine registry remained byte-identical. No new temporary checkout/home directories or engine subprocesses remained after smoke verification.
- Frontend agent: lint, strict TypeScript and production build passed.
- Frontend review: unresolved focus restoration, missing defined-symbol confidence, missing GFM table rendering, and misleading authentication-provider wording. M3 fixed the hero easing and delete-confirmation focus; M4 fixed map drawer focus; M5 resolved Hotpaths focus, defined-symbol evidence and history/explorer acceptance. M6 resolved GFM tables, artifact metadata, exact copy/fallback and generated-shim delivery.
- The combined local app is running at http://127.0.0.1:5173 for manual testing. M3–M6 browser acceptance is verified. BrowserSkill’s M6 session was closed after the user stopped it; its task-created local fixture account remains. Future browser automation requires a new user-authorized session.

## Recommended next task

M7 only, when requested: audit resource isolation, authentication/ownership, limits/deletion, accessibility and performance. Verify GitHub OAuth and PostgreSQL in an explicitly configured environment; establish hard production memory/disk/CPU ceilings and parser prewarming. Retain the existing single-agent, one-milestone, one-commit workflow. Do not execute M7 or submit upstream proposals during M6.
