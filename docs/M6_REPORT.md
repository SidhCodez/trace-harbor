# M6 — AI Brief and artifact delivery

Completed scope: Screen 8, generated editor-file capture/download, and the user's requested legacy cleanup. Single agent. No M7 implementation or production deployment.

## Result

- Agent Brief and Mental Model render the actual stored Markdown with GFM tables. Exact inline engine confidence tokens use the shared text/icon/pattern badges; untagged prose and code blocks retain their original meaning. Raw HTML and embedded images are omitted. HTTP(S) links are explicit external links.
- Copy always uses the original stored AGENT_BRIEF, including when Mental Model is selected. Keyboard activation, confirmation and a focused/selected original-text fallback are implemented. Empty, missing, loading, request-error and retry states are explicit.
- Metadata distinguishes fixture capture day from worker capture time and shows engine version/analyzed commit. The legacy `generatedAt` name is not presented as an engine generation timestamp.
- Downloads have progress, failure/retry and content-type validation. ZIPs contain reports under `docs/codebase/`, generated editor files at their documented relative paths, and `trace-harbor-manifest.json`. The visible manifest explains legacy uncaptured shims, omitted preexisting instructions, missing engine outputs and separate fixture-probe provenance.
- New worker exports capture only the ten documented write-if-absent shim paths that did not exist before extraction. Capture checks regular UTF-8 files, parent/leaf symlinks and 64 KiB per-file bounds. Privacy sanitization and the atomic validated snapshot apply. Old snapshots remain readable without fabricated shim metadata.
- Current dark DESIGN.md remains authoritative: black canvas, local Inter, one violet copy action, ghost download action, no decorative panels. Document tables/code have contained keyboard scrolling. GSAP affects at most 20 headings and is disabled under reduced motion.

## Real engine evidence

Ran the installed pinned `forensic-deepdive==0.10.0` public CLI on a temporary local Git repository containing `fixtures/tiny/source`, with source files under `src/`:

```sh
forensic extract <temporary-directory>/tiny --workers 1
```

It produced the five contract reports, ARCHITECTURE, graph and all ten documented shims. The saved `fixtures/tiny/shims.json` stores their original bytes as inert JSON. The shim probe has one synthetic commit and is explicitly separate from the older three-commit report/graph fixture. No upstream source, private module or binary graph was added. Temporary probe directories were removed.

## Validation

- `npm run check`: generated-contract drift, lint, strict frontend/browser TypeScript, **47 frontend unit tests**, production build passed.
- Ruff and strict mypy: passed.
- Default backend suite: **109 passed**, one installed-engine integration intentionally deselected. Includes archive byte equality, owner isolation, legacy compatibility, path/symlink/UTF-8/size rejection, provenance consistency, privacy sanitization and worker capture/cleanup.
- Full offline browser regression: **50 passed** (4.0 minutes). Eight new M6 checks exercise real saved Markdown, keyboard tabs and URL reload, exact clipboard CRLF bytes, clipboard denial, request/empty/missing states, download errors and successful saving, 320px overflow, reduced motion and axe accessibility.
- Real local HTTP checks: all six report JSON/ZIP contents match saved bytes. A separate bundle probe verified all ten shims, the 17-member archive and manifest, and denied cross-user access. These probes deleted their own accounts/results.
- BrowserSkill CLI/extension 0.7.1 with the user's Brave: explored before tests were authored; confirmed baseline table/timestamp defects, original-copy confirmation, corrected table rendering, legacy uncaptured-shim wording and the new six-report/ten-file bundle listing. Inspected the desktop screenshot. The baseline report-only download succeeded. The new bundle download was canceled (`USER_CANCELED`), then BrowserSkill reported the user stopped the task. Stopped/closed the owned session without resuming browser automation. Do not claim the final Brave download succeeded. The task-created local fixture account remains available; its session was closed without further account actions. API bytes and automated Chromium download behavior were verified independently.

Local logs/screenshots are ignored under `.local/m6/`; browser regression traces/report use `.local/browser-results/` and `.local/browser-report/`.

## Single-agent code review

Baseline: `1df6f2c2f7f11a300e7a5618fa65a136b797f1cc`, plus new files. Spec: root AGENTS.md Screen 8 and M6, and the latest cleanup request. Standards: root AGENTS.md, DESIGN.md, shared-contract rules and installed review skill. The user's single-agent preference overrides skill delegation.

**Standards:** resolved the non-focusable overflowing code block caught by axe. Reviewed Markdown isolation, fixed ZIP paths, owner checks, privacy, old-snapshot compatibility, exact text preservation, bounded motion and upstream/license preservation. No remaining blocking findings.

**Spec:** real shim output replaces the earlier report-only ZIP, GFM tables render, capture labels are corrected, copy remains exact, and honest states are covered. Archive layout change is documented. No M7 scope was implemented. Final Brave download remains unverified due to cancellation; this is disclosed, with API/automated-browser evidence kept separate.

## Cleanup and remaining work

Removed the retired prelaunch planning archive, obsolete main integration report, Obsidian workspace metadata and empty gitgraph scratch file. Deleted `main-v1` locally/remotely and both local backup branches. Only `main` remains; history was not rewritten. Current platform docs, installed skills, fixtures, LICENSE/NOTICE and the local upstream reference checkout remain.

Production build reports a nonfatal >500 kB main-chunk advisory and dependency compiler-directive warning; Python tests report a dependency deprecation warning. Remote CI is not claimed by this report. PostgreSQL/OAuth deployment acceptance, hard container memory isolation, parser prewarming and performance/security review remain M7 work.

Local application: `http://127.0.0.1:5173`. Choose Sign in → Continue locally → Explore the saved example → AI Brief. Stop after the M6 commit; M7 requires its own task.
