# M7 — Hardening report

Date: 2026-12-27. Single-agent implementation and review on `main`.

Implementation is complete for the verified Linux/local deployment profile. Final external GitHub OAuth acceptance remains pending: the user offered to configure credentials, but `apps/api/.env` is not present. Mocked OAuth tests must not be presented as real GitHub consent. No public deployment is claimed.

## Changes

- Whole-job Bubblewrap/systemd isolation: unprivileged user, private mount/PID/user namespaces, read-only trusted runtime, no host home/database/configuration/secrets, bounded tmpfs, cgroup memory/swap/CPU/PID/runtime limits and complete cancellation cleanup. Engine and private stdio MCP remain worker-only.
- Version-pinned public parser prewarming, immutable cache mounting and production startup checks. Ten grammar variants cover the nine documented languages plus TSX. Provisioning does not duplicate engine analysis.
- SQLite foreign-key enforcement; SQLite file/PostgreSQL advisory ownership locks prevent concurrent startup recovery against the same database. One process remains the supported topology.
- OAuth state consumed in one transaction, bounded callback inputs, session rotation and strict provider response validation. Host admission, authenticated read limits, retry headers and response security headers complement existing Origin/body/owner controls.
- Contextual page titles, account-confirmation focus restoration and explicit drawer placement. Production CSS testing found a genuine offscreen retry-control defect; removing centering utilities from drawers fixes it without changing the design.
- PostgreSQL CI service and production-build browser acceptance; deployment examples and operational instructions in [DEPLOYMENT.md](DEPLOYMENT.md).

## Verification

- **130 backend offline tests passed**, including OAuth state/session/provider failures, cross-user access, URLs, quotas, unsafe inputs, deletion, atomic reanalysis, restart recovery and read-model correctness. Ruff and strict mypy passed.
- **5 real Linux sandbox tests passed**: namespace/environment visibility, kernel memory and disk enforcement, CPU/task settings, safe error transport, cancellation and offline read-only parser cache. These are not mocked isolation checks.
- **1 PostgreSQL integration test passed** on PostgreSQL 18.7, installed as an extracted local runtime with a private Unix socket and no TCP listener. It verifies publication/rollback, owner isolation, duplicate-process rejection, restart persistence and account deletion in a disposable schema. CI has its own PostgreSQL service.
- **47 frontend unit tests passed**; contracts, lint, TypeScript and production build passed. The build still reports the approximately 505 kB entry-chunk advisory and the dependency's `use no memo` bundler notice; neither failed compilation.
- Production browser regression results are recorded after the final run below. The suite covers all eight views plus sign-in/About/Account, keyboard interactions, narrow layouts, axe checks, reduced motion, safe Markdown and downloads. It uses saved API responses, real React components and locally bundled fonts.
- Stored overview sample: **301 ms** until visible against the local production build and saved fixture responses (2,000 ms target). This is a local browser sample, not hosted latency or a cross-device guarantee. Existing tests exercise 1,000-row pagination and a 300-node map.
- Offline integration probe: disabled namespace networking, loaded all ten cached grammar variants, initialized a trusted one-file Python fixture, invoked the public `repo-clone extract` CLI and private MCP export. Observed 1 supported file, 1 definition, 2 graph symbols, 1 commit and 6 reports; no analyzed code executed.
- Live HTTP smoke after API restart: GitHub Hello-World clone → isolated extraction → private MCP → validated stored snapshot completed. Missing-repository failure, invalid URL, frozen terminal elapsed time, owner isolation and cleanup passed. Read-model HTTP smoke matched saved counts, graph/history projections and every report byte; both smoke accounts were removed.

Ignored evidence: `.local/m7/`, including sandbox/PostgreSQL/backend logs, offline probe, live HTTP smoke, production browser log and screenshots. Browser traces/report are under `.local/browser-results/` and `.local/browser-report/`.

## BrowserSkill and installed skills

Used the installed architecture skill on the platform directories only; selected whole-job isolation, queue ownership and authentication validation. Used the UI skill for accessibility/interaction work while preserving DESIGN.md. Reviewed Standards and Spec sequentially per the user's single-agent preference. No skills were reinstalled and engine code was not edited.

BrowserSkill CLI/extension 0.7.1 in Brave explored the live About/Account pages and delete-confirmation cancellation before the new tests were authored. The user later closed the Agent Window; its session ended and was not resumed. Consequently, no additional Brave automation or live OAuth journey is claimed. The independent Playwright suite uses its own browser profile and test fixtures.

## Security checklist and scope

| Requirement | Evidence / status |
|---|---|
| Public GitHub URLs only; repository code never executed | Admission tests, fixed clone/engine commands, no submodules/hooks/editor-file execution |
| CPU/memory/disk/time limits and cleanup | Real cgroup/tmpfs tests, cancellation and live-job smoke |
| User quotas/rate limits and ownership | Offline HTTP tests; owner predicates before private ETags |
| Repository text and author privacy | Inert Markdown/text rendering, saved-output and redaction tests; no author email read-model fields |
| Delete repository/account | Cancellation-before-removal, database and browser retry tests |
| Secrets and content-free logging | Empty `.env.example`; cleared worker environment; ignored local configuration; no callback access logs |
| About/footer attribution and licenses | Live page exploration, browser assertions, preserved third-party asset licenses |
| Accessibility and reduced motion | Focus/title fixes, production axe/keyboard/viewport suite; no universal WCAG certification claimed |
| PostgreSQL | Actual disposable-server acceptance plus CI job |
| Live GitHub consent and public repository listing | **Pending user configuration and browser consent** |

The worker network is not an egress allowlist. The topology is single-instance; do not deploy multiple instances or automatic PostgreSQL failover without additional coordination. Production proxy examples require domain/TLS/CSP validation on the chosen host. These are documented operating boundaries, not claims that a public production deployment was tested.

## Single-agent review

**Standards:** reviewed the change from `b5b7271` against root AGENTS.md, current dark DESIGN.md, public-contract constraints and the review skill's maintainability baseline. No private engine imports, engine edits, fabricated confidence claims or new UI libraries. Fixed provider validation and production drawer placement findings. Runtime/cache responsibilities remain behind the existing worker interface.

**Spec:** M7 code, local security, database and browser verification are provided. External OAuth acceptance is explicitly incomplete; no credentials or consent were invented. M8 is reported separately. Reports distinguish local evidence, configured CI and observed remote CI status.
