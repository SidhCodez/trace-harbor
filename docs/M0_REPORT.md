# M-1 / M0 handoff

Scope ends here. No M1 runner, analyze/job endpoints, OAuth or any of the eight product screens was built.

## M-1

Exact invocation: clone the public URL into a temporary directory, then `forensic extract <local-path> --workers 1 --timings`, with the published engine pinned to 0.10.0 and mcp<2. The command does not accept GitHub URLs as remote clone requests. Full commands, real output structure, V1–V12 and limitations: [ENGINE_CONTRACT.md](ENGINE_CONTRACT.md). Corrected entity fields: root AGENTS.md §5.1 and [READ_MODEL.md](READ_MODEL.md).

Most material findings: symbols ranked by distinct callers; PageRank available only in Markdown; no structured entry-point flag; file-scoped history/bus factor; definition counts exclude synthetic graph module symbols; CLI query is Markdown search. Public MCP supplies structured data but cannot be deployed under SEC-6. No private engine imports or upstream modifications.

## M0 implementation

- Root npm workspaces + one package-lock.json. Existing Vite scaffold inspected and adapted.
- apps/web: React 19, Vite, strict TypeScript, React Router, TanStack Query providers; boot-only honest status text with upstream attribution.
- Tailwind v4 @theme contains Slush colors, scale and radii plus semantic shadcn aliases. Registry spacing uses explicit pixels because Slush `--spacing-8` means 8px, whereas conventional Tailwind `h-8` means 32px. Buttons/pills have 1600px radii, cards 20px and dialogs 40px. No shadows, gradients or dark mode.
- Antonio and Inter are bundled from local Fontsource packages into production WOFF2 assets, with OFL notices. No runtime font CDN.
- Seven existing shadcn primitives retained/restyled: button, card, badge, table, tabs, input, dialog. Radix keyboard and dialog semantics retained. Tabs orientation and state selectors corrected.
- Existing EvilCharts Recharts area/bar variants adapted to static solid-fill rendering; Motion, random loading plots, gradient/glow and dark-theme features removed. Empty/loading states use honest text. MIT provenance/license retained. Both charts compile and render in DOM tests. React Flow, GSAP + @gsap/react and Lucide installed for future screens, with no unused motion implementation.
- Shared ConfidenceBadge, ConfidenceMixBar and ConfidenceChips use packages/contracts types and a single validated percentage helper. All tags have black text, colored icon, distinguishable shape and line pattern; counts include zeros. Tiny nonzero ambiguous shares remain visible in text. Zero total is explicitly empty; invalid counts fail instead of masquerading as zero.
- apps/api: FastAPI boot skeleton with public `/health` only, pinned requirements, empty-valued .env.example and dev checks. SQLite documented as local default; no database initialization or migrations yet.
- packages/contracts: minimal confidence/health/error types and shared health JSON Schema checked across languages.
- fixtures: real Hello-World output, authored tiny Python source and saved engine Markdown/sanitized JSON, CLI help/tool schemas, metadata and reanalysis comparison. No raw graph containing author identities committed. Unit tests need no clone or engine execution.
- Root LICENSE/NOTICE copied byte-for-byte from upstream; web boot shell and root README credit the engine. Skills and lockfile were not reinstalled or updated.

## Validation

- Frontend: lint with warnings treated as errors, strict typecheck, **17 unit/component tests**, production build.
- Backend: Ruff, strict mypy, **1 health schema/response test**. A dependency deprecation warning from Starlette/AnyIO remains; no test failure.
- CI: `.github/workflows/ci.yml` runs the corresponding web and Python checks. Commands passed locally. **Hosted GitHub Actions status is unverified** because no commit/push was requested or performed.
- Review skill: Standards initially reported 2 findings (spacing collision, contrast); Spec initially reported 2 findings (same spacing collision, Radix tabs). All three distinct issues fixed; reviewers rechecked with **zero remaining blockers per axis**. Tabs keyboard behavior independently retested by reviewer.
- Browser visual check was attempted, but CUA had no available browsers. DOM tests and compiled CSS are verified; desktop/mobile screenshots and real browser layout remain unverified.
- Upstream Git status still contains exactly its five pre-existing deleted Markdown files; no new upstream change. Other pre-existing root/core-modules deletions were not restored or modified; root README was intentionally replaced with the new platform documentation. No commit made.

## Unresolved decisions / limits

1. Production structured transport: request a public versioned CLI export from upstream or obtain a team decision changing SEC-6. Do not silently launch MCP in production or read private graph internals.
2. Antonio has native 100–700 weights. Requested 800 display token is retained, but a real 800 font face is unavailable; resolve synthesis/substitute treatment before display UI in M3.
3. Worker resource limits, launch history depth, production PostgreSQL hosting and quotas are not chosen by this foundation run.
4. Fixture verification exercises Python and unsupported-file handling, not all nine parsers or ambiguous call resolution. Forced unchanged reanalysis proves Markdown equality for this fixture, not universal changed-input/crash convergence.
5. Architecture skill dependencies codebase-design/grilling/domain-modeling are absent. Available architecture survey and required visual/review skills were used without installing anything.

## M1 next actions — not executed

1. Define and document initial clone/history/CPU/memory/disk/time limits and worker isolation.
2. Add persistent owner-scoped repo/job records and terminal-state recovery. Plan OAuth ownership before externally exposing analysis routes.
3. Add shared analyze/status schemas, strict public GitHub URL validation and consistent errors.
4. Implement the bounded clone + extraction subprocess in the worker, sanitized event logging and guaranteed temporary-directory cleanup. Never execute repository code or hooks.
5. Implement POST /analyze and GET /job/{id} using actual worker lifecycle; do not claim undocumented internal engine progress.
6. Test fixture success, subprocess timeout/failure, unsafe paths/symlinks, limits, access isolation and restart recovery offline.
7. Resolve public structured export before M2 read-model ETL. Keep stored results atomic during future reanalysis.

Temporary cloned/fixture repositories and their engine registry entries were cleaned up after saving evidence. The isolated Python dependency environment remains in /tmp for reproducibility during this session.
