# M5 — Hotpaths, Archaeology and Explorer

2026-12-27. Single-agent implementation and review. **M5 accepted: 7 of 10 milestones complete.** M6 and later acceptance remain separate.

## Delivered

- **Hotpaths:** symbols ranked by distinct callers, all three incoming CALLS confidence counts including zero, language/sort filters, 25-row table pages and URL state. Lazy drawer includes complete symbol identity, independently paginated callers/callees/file commits, history availability and list completeness. Escape returns focus to the row; direct URLs return it to the sort control. Commits are explicitly containing-file history.
- **Archaeology:** ranked covered-file touches using the installed EvilCharts variant, full paths/counts in an accessible table, actual co-change pairs, recent commits and explicit coverage/scope. Clone depth is never called an exact commit count. Missing global ownership/bus factor is honest; per-file values remain in Explorer. No invented clusters, symbol centrality or complete time series.
- **Explorer:** lazy keyboard file tree, shareable selected file, real DEFINES confidence on symbols, incoming/outgoing relationships, engine-provided file ownership/bus factor and recent history. Missing history export is distinct from zero touches in the analyzed window. Graph co-change neighbors remain visible in both cases. Missing File nodes are described as unknown parser coverage, not definitely unsupported languages. Large symbol/relationship lists render 40 per page; history/pair/author lists render 20.
- **Contracts/API:** optional FileDetail.definitions from stored edges; bounded HotpathDetail with independent pages, totals, symbol identity and history metadata. Owned snapshot reads and private caches remain enforced. No engine changes or database migration.

Dark surfaces, local Inter, the existing 3D particle brain, confidence colors/shapes and reduced-motion behavior are preserved. No new UI/chart/animation dependency or visual asset was added.

## Real browser verification with BrowserSkill

The requested [Tencent BrowserSkill](https://github.com/Tencent/BrowserSkill) was installed using its verified official CLI release and matching Codex skill: CLI/extension 0.7.1, protocol 2.1. Canonical skill: `/home/siddiq/.agents/skills/browser-skill/SKILL.md`. BrowserSkill identifies the user's Brave instance as Chromium/Chrome 159. Background Agent Windows were used; user tabs were not borrowed.

Refore HTML to Figma injected extension content that initially blocked page inspection. The user temporarily disabled it. BrowserSkill then explored the live local app before new test code was written. Baseline observation confirmed the missing drawer focus, absent definition badges and misleading unsupported-language wording.

Final live checks used a task-created local account and the saved tiny engine fixture through the running API, without mocked success responses:

1. Hotpath sort/language URL changes, actual caller and file commits, drawer Escape and exact return focus.
2. Exact chart table path/count, partial history coverage, ownership absence and INFERRED co-change pair.
3. Lazy tree arrows/Enter, helpers/main/notes selection, three actual EXTRACTED definitions, unknown source locations, missing history and parser-coverage wording.
4. Phone emulation at 390×844, screenshot inspection, black canvas and measured document width equal to viewport width. Desktop drawer screenshot inspected. App reduced-motion toggle checked and restored.
5. Inspected the real HotpathDetail HTTP response. Eight endpoint projections captured in Brave compare exactly with `fixtures/web/evidence.json`: hotpath list/detail, archaeology, root/src children and all three file details.
6. Separately blocked the observed Hotpaths GET with a task-local BrowserSkill rule. Verified error UI, removed the rule and clicked retry to fetch real data successfully. The sole console error was this deliberate `ERR_BLOCKED_BY_CLIENT`; no unexpected console errors were captured.
7. Deleted only the task-created account, verified its repository is gone, stopped capture and closed the Agent Window session. The shared daemon remains available.

Final debug export retained 304 requests and 25 operations, with no reported capture drops and no active rule. This is a bounded main-frame development capture, not a production performance benchmark or device test. No new GitHub extraction was needed for M5; M1/M2/M4 already verified the engine integration, and these views are tested against saved real output.

Local ignored evidence:

- `.local/m5/baseline-debug.json`, `.local/m5/final-brave-debug.json`
- `.local/m5/browser-verification.json` (fixture comparison and cleanup summary)
- `.local/m5/brave-hotpath-drawer.png`, `.local/m5/brave-explorer-mobile.png`, `.local/m5/brave-hotpaths-mobile.png`
- `.local/m5/api-tests.log`, `.local/m5/final-web-check.log`, `.local/m5/all-browser-tests.log`

## Automated verification

- Backend: **91 offline checks passed**, one live-engine check intentionally deselected. Includes 12 new M5 cases covering exact fixtures, actual definition evidence/no snapshot mutation, all sort metrics, 1,000 rows, filter/page clamping, independent detail pages, legacy completeness and cross-account access before cache lookup. Ruff and strict mypy passed.
- Frontend: **43 unit checks passed**; generated contracts, lint, TypeScript including browser tests, and production build passed.
- Browser regression: **42 checks passed** (14 new M5 checks plus all 28 existing regressions), including axe with zero violations on the checked M5 views at 320px and 1366px. New M5 coverage includes keyboard/focus, URL/reload, bounded 1,000-row data, independent pages, missing/uncertain evidence, loading/error/retry/empty states, chart alternatives, reduced motion, 320px/desktop overflow and axe accessibility.
- Existing CI automatically discovers the new backend and browser tests. These are local results; no remote GitHub Actions run is claimed.

The first M5 browser pass caught two test locator mistakes and an expanded-folder accessible-name issue. Those were corrected; targeted keyboard and accessibility checks passed before the final regression run. The build retains existing large-chunk/dependency-directive warnings; the backend retains a Starlette/AnyIO deprecation warning. They do not fail the checks.

## Review

Applied the installed code-review skill on Standards and Spec axes in one agent, as requested. HEAD baseline is `70bb255bfc8d47544617983d9025b4c8116fdd2c`; because the current app is largely untracked, actual M5 changes were also compared with the pre-work copies in `.local/m5-before/`. New evidence components, contracts, tests and docs were included. Unrelated old deletions and upstream files were preserved.

**Standards:** resolved missing definition evidence, fabricated tags on untagged metadata, focus restoration, expanded-tree naming and narrow-screen wrapping. Shared history formatting and bounded projection logic avoid divergent scope labels. No remaining M5-blocking finding. Broader Shared.tsx organization and transport redesign are deferred rather than expanded into this milestone.

**Spec:** verified engine-backed values, confidence scope, honest missing/partial states, page bounds, keyboard/reload behavior, chart text alternative and responsive design. Unavailable centrality/global ownership/clusters are reshaped according to V2/V4–V8 and P2/P7. Root screen specs now record those verified semantics. No M6 work was undertaken.

Architecture skill report: `/tmp/architecture-review-m5-20261227-155719.html`. Selected stored-inspection and shared-history candidates; no global state/database/library redesign. Design skill was applied within DESIGN.md limits; its conflicting library, scroll, avatar and delegation suggestions were not adopted. BrowserSkill's actual browsing/debugging workflow was used, in addition to repeatable Playwright regressions.

## Limits and handoff

- File/history responses are still composite stored read models with a 1 MiB guard; client list pagination limits rendering, not transport for every array. Existing export coverage bounds remain visible.
- Saved evidence verifies the tiny Python fixture, not every supported language or repository shape. Production OAuth/PostgreSQL, hard resource ceilings and deployment hardening remain M7.
- Refore can be re-enabled now. It may need to be temporarily disabled again for future BrowserSkill inspection.
- App remains at **http://127.0.0.1:5173**, API at **http://127.0.0.1:8000**. Choose **Continue locally → Explore saved example** to test. The M5 test account was removed.
- Next milestone: **M6 only** — validate original AI Brief/Mental Model rendering, GFM tables, copy/download fidelity, safe generated shims and capture-time wording. Do not treat pre-existing implementation as acceptance.
