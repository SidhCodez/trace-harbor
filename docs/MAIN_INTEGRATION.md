# Main branch integration — 2026-12-27

The user requested replacing the prelaunch on `main` with the current platform and committing each future milestone.

## Scope and history

- Current platform through accepted M5 is one baseline checkpoint from the accumulated `main-v1` working tree. Existing unfinished M6/M7 code is preserved with its acceptance status clearly recorded; this integration does not complete those milestones.
- Merge into `main` using normal two-parent history. Preserve the pre-integration main tip with a local backup branch. Do not reset, rewrite published history or force push.
- Remove the root static prelaunch and obsolete `core-modules` inventory. Preserve main-only planning documents in `docs/archive/pre-platform/`, maintaining their original bytes and relative directory grouping. The archive avoids root `DOCS`/`docs` case collisions and is not the active specification.
- Keep the local upstream engine clone untouched and ignored. Runtime setup uses the pinned published package. Include unchanged Apache-2.0 LICENSE/NOTICE, engine attribution, installed project skill definitions and their lockfile.
- Exclude local runtime databases, sessions, debug captures, dependencies, builds and the unrelated `untitled.gitgraph` note.

## Standards review

Applied the installed code-review skill with one agent, following the user's single-agent preference. Reviewed staged scope against root AGENTS.md, DESIGN.md, milestone reports and the new commit policy. Existing application validation is documented in M5_REPORT.md. Integration introduces no product behavior or engine changes; only source whitespace/import placement cleanup, Git hygiene and documentation change.

Staged known credential-pattern scan, empty `.env.example`, license-byte comparisons and whitespace validation passed. Original font licenses and captured CLI help retain their original whitespace through narrow path-specific Git attributes. No remaining blocking Standards finding. Known production hardening limitations remain M7.

## Spec review

The active React/FastAPI platform replaces the prelaunch. Main-only documents are retained as history rather than overwritten or represented as the current architecture. M-1 through M5 remain seven accepted milestones; M6 is still next. Root AGENTS.md and MILESTONE_STATUS.md require one reviewed, tested milestone commit per future milestone. No remaining blocking Spec finding.

## Validation

- Before checkpoint: `npm run check` (contracts, lint, typecheck, 43 unit tests, production build).
- M5 acceptance immediately before integration: 91 backend checks and 42 browser regressions, including live BrowserSkill evidence and exact fixture comparison, all recorded in M5_REPORT.md.
- Validate the merged tree in an isolated checkout and check the final remote/local main tips before handoff. Record the final outcome in DECISIONS.md.

This is repository integration, not production deployment. The existing local web/API services remain available for manual testing.
