# M3 — Landing, status and overview

Completed 2026-12-27 with one agent. M-1, M0, M1, M2 and M3 are now accepted: **5 of 10 milestones**. M4 onward remains separate work. No commit, deployment, external message or upstream modification was performed.

## Delivered behavior

- **Landing:** approved headline and feature names, static Slush stickers, black primary action, local fonts and restrained GSAP intro. Enter and the button share the same URL validation as the API/worker. Invalid URLs do not submit; pending input is disabled; retry validates the current value. A pasted URL survives sign-in. Recent jobs link to their correct destination; GitHub selection uses the same action.
- **Status:** the three genuinely observable wrapper stages (clone, extraction, export/storage), server elapsed time, completed-stage progress, queued/failed/cancelled/completed states, retry and results navigation. Poll every 2 seconds, slow to 10 seconds while hidden, stop on terminal/permanent errors. Preserve last known progress during outages and explicitly indicate offline/reconnecting states. The long-run note defaults to 120 seconds; positive `VITE_LONG_RUN_SECONDS` in `apps/web/.env` changes it at Vite startup/build.
- **Overview:** source/definition/graph-symbol/commit counts retain their actual meanings. Confidence appears before stats and fits the initial 1366×768 laptop viewport; its panel ends at about 716px for the saved fixture. All three counts, including zero, remain visible. Coverage limitations are clearly announced in an expandable panel. Inventory files outside the source graph are not asserted to have unsupported languages. Clone depth, saved history, and unknown legacy history scope are distinguished. Fixture provenance stays explicit; only live repositories offer re-analysis.
- **Shared behavior:** route focus and scroll reset, restored delete-dialog focus, effective system/user reduced-motion state, accessible static values alongside visual count-ups, readable 12px-minimum UI metadata on the three screens, and a useful JavaScript-disabled explanation.

The engine does not supply live internal parse/history/graph/report progress. Showing three wrapper stages is the verified M-1 adaptation, not an invented five-stage engine timeline. No new analysis is computed by the UI.

## Skills and design

Applied installed `build-awwwards-quality-sites`, `improve-codebase-architecture` and `code-review`. The user's single-agent preference governs all three. No skills or plugins were installed or updated.

Design direction: a light Slush poster with Antonio display text, Inter controls, sky/white/gray sections, flat sticker accents and black pill actions. Existing Lucide icons provide the interface artwork; no invented illustrations, customer imagery or external media. GSAP stays on permitted chrome with `useGSAP` cleanup and reduced-motion guards. No bounce, scroll animation, shadow, gradient or additional UI framework was introduced. Desktop headline size is 200px; constrained layouts use DESIGN.md's 160/110/70px steps, with fluid reduction to roughly 55px on 320px phones to avoid clipping. Antonio's installed native range ends at 700; the requested 800 token remains browser-synthesized, as previously documented.

Architecture candidates selected before changes: one canonical repository admission rule, and a job-polling module that owns interval/visibility/error policy. A generic state store and styling rewrite were deferred. Report regenerated after the environment interruption at `/tmp/architecture-review-m3-20261227-151808.html`. Missing companion skills were not installed. The browser connector exposed no browser, so local Playwright/Chromium was used for actual exploration and screenshots. No Android-device acceptance is claimed.

## Verification

| Check | Result |
|---|---|
| Contract drift, lint, strict types, frontend unit tests, production build | Passed; 43 unit tests. Browser test code is included in lint/type checks. |
| Backend regression suite | 70 offline tests passed; Ruff and strict mypy passed. The separate engine integration marker is intentionally excluded from the default suite. |
| Offline browser acceptance | 16 tests passed with one worker. APIs are intercepted using saved evidence and explicit failure/job scenarios; requests cannot fall through to the developer API. |
| Final offline/reconnect and motion refinements | Relevant polling and keyboard/reduced-motion browser tests rerun after review; passed. Lint, types and build rerun. |
| Real browser/engine journey | Passed in 27.8 seconds: local sign-in → public Hello-World URL → observed stages → reload → real stored overview → re-analysis → overview. Its account was deleted successfully. |
| Responsive layout | Landing/status/overview checked at 320, 375, 768, 1366 and 1440px; screenshots visually inspected. No horizontal overflow or clipped headline. |
| Accessibility | Axe WCAG A/AA checks on all three screens at 320 and 1366px reported zero violations. Keyboard skip/navigation, delete-dialog focus, form errors, system/user reduced motion and JavaScript-disabled text verified. This is not a full screen-reader/device certification. |
| Polling | Request timing checked at 2s/10s, with a simulated document-visibility event; actual browser offline mode also tested. Terminal and missing jobs stop polling. |
| Data | Browser summary matches saved engine counts and metadata, apart from its test repo ID: 2 files, 3 definitions, 5 graph symbols, 3 commits; 16 EXTRACTED / 1 INFERRED / 0 AMBIGUOUS. |
| CI | Workflow now installs Chromium and runs offline browser acceptance. Equivalent local commands pass; no remote GitHub Actions run is claimed. |

Screenshots and the HTML browser report are local, ignored artifacts under `.local/browser-results`, `.local/browser-live-results` and `.local/browser-report`. The saved API response and provenance live in `fixtures/web/`. Earlier interrupted/failed checks were resolved; they are not counted as successful evidence.

## Standards review

Baseline: `70bb255bfc8d47544617983d9025b4c8116fdd2c`, scoped to M3 changes plus their untracked files; unrelated pre-existing deletions excluded. Sources: root AGENTS.md, DESIGN.md, user build prompt, corrected engine/read-model contracts and the review skill's smell baseline.

Resolved: forbidden hero bounce and blue action surfaces; undersized metadata; clipped phone headline; an invalid accessible name on a generic span; duplicated browser/server URL policy; descendant list CSS incorrectly styling confidence chips; missing dialog focus restoration. A dedicated polling module keeps the policy in one place without another store. No remaining M3-blocking standards findings.

## Spec review

Resolved: confidence below the first viewport, misleading unsupported-file/history wording, retry bypassing validation, permanent errors polling indefinitely, and offline state silently showing stale progress. All M3 states and the real URL-to-overview journey are verified. No remaining M3-blocking spec findings.

GitHub OAuth credentials/provider round-trip and PostgreSQL/production deployment remain M7 work. The GitHub repository picker is verified with controlled API responses; the real run uses the explicitly labeled local session. Chromium desktop/responsive emulation is the tested browser scope. Build warnings remain for an approximately 501KB initial chunk and a dependency's `use no memo` directive; the build succeeds, and broader performance hardening remains M7.

## Local handoff and next milestone

Open http://127.0.0.1:5173 → **Sign in → Continue locally**. Paste `https://github.com/octocat/Hello-World` for a real run, or choose **Explore the saved example** for the richer fixture without cloning. Restart both services with `npm run dev:all` if needed.

For repeatable browser tests, install Chromium once with `npx playwright install chromium`, then run `npm run test:browser`. A compatible existing Chromium can be selected with `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. With the full local app running, `npm run test:browser:live` explicitly opts into GitHub/engine access. It cleans up its own local account.

Next: **M4 Architecture Map only**—verify bounded data and confidence filters, pan/zoom/selection, keyboard operation and reduced motion, and fix the map detail drawer's focus restoration. Do not start M5–M8 as part of that task.
