# M1 — Engine runner

Completed locally on 2026-12-27, with one agent. M1 acceptance is satisfied: a real job runs through the API, stores engine outputs, and reports failures cleanly. M2 and later milestones remain separate acceptance tasks.

## Delivered and verified

- `POST /analyze` validates a public GitHub URL and returns HTTP **202** with `jobId` and `repoId`. Extraction runs in the worker, outside the request handler.
- `GET /job/{id}` returns owner-scoped durable state, server timestamps, elapsed seconds, observed stages and sanitized errors. Stages are **clone → extract → export**; no invented AST/history progress.
- Queued work resumes after restart. Interrupted running work becomes failed with retry guidance. Deleting an active repository and graceful shutdown cancel the worker and await cleanup.
- Results become visible together with `completed` in one transaction. Invalid output fails before publication; failed reanalysis keeps the previous successful snapshot.
- The worker invokes pinned `forensic-deepdive==0.10.0` through the public CLI and approved private stdio MCP transport. It runs no repository code and changes no upstream source.

The effective extraction sequence is:

```text
git -c core.hooksPath=/dev/null -c core.fsmonitor=false -c credential.helper= \
    -c protocol.file.allow=never clone --no-local --no-recurse-submodules \
    --single-branch --depth=100 -- https://github.com/<owner>/<repo> <temporary-checkout>
forensic extract <temporary-checkout> --workers 1
forensic serve --repo <temporary-checkout>
```

The last command serves only a private subprocess pipe for public `query_tool`/`archaeology_tool` calls, then exits. It exposes no MCP network listener. Each command has a disposable home; temporary checkouts and homes are removed after success/failure.

## Evidence

| Check | Observed result |
|---|---|
| Real HTTP success | `octocat/Hello-World`, commit `7fd1a60b01f91b314f59955a4e4d4e80d8edf11d`, reached completed; clone, extraction and export stages observed. |
| Stored output | All five required Markdown reports retrieved with metadata; snapshot reports 0 supported sources, 0 definitions, 2 commits and 1 unsupported file. Empty code analysis is represented honestly. |
| Nonempty source fixture | Real engine/MCP regression on an authored local Python repository: 1 source file, 2 definitions, 3 symbol nodes, 1 commit, 6 EXTRACTED relationships and 1 caller for `greet`. |
| Real clone failure | A random nonexistent GitHub repository reached failed with `SUBPROCESS_FAILED`; clone failed and later stages stayed pending; no result was published. |
| URL rejection / ownership | Invalid host rejected before job creation; another session cannot read the job or its results. |
| Terminal time | Elapsed time stops increasing after completion. |
| Cleanup | No new temporary checkout/home directories remained, operator registry unchanged byte-for-byte, no engine subprocesses remained. Smoke accounts/results deleted. |
| Durable lifecycle | Automated checks cover queued restart recovery, interrupted-running recovery, shutdown, deletion cancellation, active-job exclusion, quota persistence and continued processing after invalid output. |

Final local commands:

```sh
apps/api/.venv/bin/python -m pytest -q apps/api/tests
apps/api/.venv/bin/ruff check apps/api
apps/api/.venv/bin/mypy --config-file apps/api/pyproject.toml apps/api/src
npm run contracts:check
npm run smoke:m1
```

**58 backend tests passed**, Ruff passed, strict mypy passed for 11 source files, contract drift check passed, and HTTP smoke passed. One dependency deprecation warning remains from Starlette's AnyIO portal alias; it did not affect results. GitHub Actions was not run remotely. No browser acceptance claim is made.

## Review and limits

**Standards review:** resolved direct editing of the engine's registry format by isolating subprocess homes; resolved differing API/worker URL policies. Engine ownership, public-contract use, sanitized failures and honest phases retained. No remaining M1-blocking findings.

**Spec review:** verified the complete success/failure path, persistent jobs, output storage and cleanup. Added missing queued-restart/shutdown/output-rejection checks. Fixed smoke expectations to HTTP 202 and local restart detection for TIME_WAIT sockets. No remaining M1-blocking findings.

This is the **single-process local SQLite** acceptance target. Production PostgreSQL, OAuth credentials, multi-process coordination and a hard container/cgroup memory ceiling remain later hardening work. Current subprocess controls include 180 seconds CPU time, 5 minutes per stage / 10 minutes total, a 2 GiB resident-memory watchdog, file/output limits, bounded clone depth and symlink rejection. The watchdog is a sampled safeguard, not a hard production memory ceiling. Clone depth is not a promise of exactly 100 total commits in a branching history.

## Local handoff and next task

The app is running at **http://127.0.0.1:5173**. Choose **Sign in → Continue locally**, then analyze `https://github.com/octocat/Hello-World`. The API health endpoint is http://127.0.0.1:8000/health. If stopped, restart from the workspace root with `npm run dev:all`.

The existing UI is available for manual testing; UI milestones remain pending. The next selected task should be **M2**: compare every stored field/count with saved engine fixtures, verify atomic replacement and document missing/partial data semantics. It was not executed as a separate milestone in this task.
