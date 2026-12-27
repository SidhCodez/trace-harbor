# Trace Harbor API

Run the project through the root local supervisor, or use Python 3.12:

```sh
uv venv apps/api/.venv --python 3.12
uv pip install --python apps/api/.venv/bin/python -r apps/api/requirements-dev.txt
LOCAL_MODE=true apps/api/.venv/bin/uvicorn trace_harbor_api.main:app --app-dir apps/api/src --host 127.0.0.1 --port 8000 --no-access-log
```

Use **one API process/worker**. Its durable database queue is consumed by one background task; only that task launches the engine subprocess. The database defaults to `.local/trace-harbor.sqlite3`. A `postgresql://` or `postgresql+psycopg://` DATABASE_URL selects PostgreSQL through SQLAlchemy; the PostgreSQL path has been integration-tested against a disposable PostgreSQL 18.7 database and is covered by a dedicated CI job. Schema creation initializes the first version; future schema changes require migrations before upgrades.

## Configuration

Configuration reads environment variables. The root supervisor optionally loads apps/api/.env. `.env.example` deliberately contains empty values.

- `LOCAL_MODE=true`: permits the explicitly labeled local testing session and saved fixture import only from a loopback client with a loopback Host. Defaults false. Never enable it on a hosted deployment.
- `DATABASE_URL`: SQLite default above, or PostgreSQL.
- `FRONTEND_URL`: allowed browser origin and post-login redirect. Default `http://localhost:5173`; the root supervisor uses `http://127.0.0.1:5173`.
- `GITHUB_CALLBACK_URL`: register this exact URL in your GitHub OAuth application. Default `http://localhost:5173/api/auth/github/callback`; root supervisor uses the 127.0.0.1 equivalent.
- `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `SESSION_SECRET`: required to enable GitHub sign-in. SESSION_SECRET must be at least 32 characters outside local mode. Use a securely generated secret. Never paste credentials into chat or commit them.
- `DAILY_JOB_LIMIT`: default 5 successful enqueue requests per account per UTC day. Deleting results does not reset this quota.

GitHub OAuth uses state validation, PKCE, HttpOnly SameSite cookies, and encrypted stored tokens. Public owned repositories only are listed. Expired GitHub tokens prompt another sign-in; refresh-token rotation is not implemented. Production cookies require HTTPS. Keep Uvicorn access logs disabled because callback URLs carry temporary authorization codes.

All mutations require `Content-Type: application/json`; browser Origin/fetch-site checks protect session requests. Bodies are bounded even when chunked. The Vite proxy preserves the browser Host and strips /api. No CORS wildcard or exposed MCP listener exists.

## API and storage behavior

Routes follow docs/IMPLEMENTATION_CONTRACT.md and packages/contracts/schema.json. All repo/job reads and mutations filter by the session owner. Sessions, jobs, snapshots and per-day quota usage survive restart. Running jobs become failed after a restart; queued jobs resume. Failed reanalysis leaves the last completed snapshot intact. Deletion cancels active subprocess work before deleting data.

Graphs default to 300 nodes, with a maximum of 1,000 nodes and 2,000 rendered edges; counts and truncation remain explicit. Read responses over 1 MiB are rejected rather than silently truncated. Finished results use private ETags and compression. Artifact ZIP includes available reports under `docs/codebase/` and captured engine-generated editor shims at their original paths; the manifest discloses missing or pre-existing files. Legacy snapshots remain report-only.

`POST /demo` imports saved real engine output, identifies it as a fixture, and does not invoke a live clone. `POST /analyze` accepts only canonical public GitHub HTTPS repository URLs. Generated shims and repository code are never executed.

## Validation

```sh
apps/api/.venv/bin/ruff check apps/api
apps/api/.venv/bin/mypy --config-file apps/api/pyproject.toml apps/api/src
apps/api/.venv/bin/pytest -c apps/api/pyproject.toml apps/api/tests
```

Offline platform tests cover session/CSRF isolation, cross-user access, shared response schemas, original artifact ZIP bytes, invalid URLs, job completion/failure, atomic reanalysis, limits, cancellation/deletion, startup recovery and oversized chunked bodies. Live OAuth still requires configured credentials and browser consent; deterministic provider-response tests do not replace that acceptance. PostgreSQL integration is opt-in with TEST_POSTGRES_URL.

The installed-engine integration is opt-in: `apps/api/.venv/bin/pytest -c apps/api/pyproject.toml -m engine apps/api/tests/test_engine.py`. It creates its own local repository and may require parser dependencies. The default suite uses saved/crafted evidence and does not invoke extraction or clone a remote repository. `npm run smoke:m2` checks the running HTTP read model against the saved fixture and removes its temporary accounts.

M2 validates semantic snapshot consistency as well as JSON shape before publication. See `docs/READ_MODEL.md` for count scopes, partial history, timestamp provenance and compatibility with older snapshots. ARCHITECTURE is optional; the other five reports are required. Artifact text is byte-preserved unless privacy/control-character redaction is necessary and explicitly warned.

M7 runs each complete job in a Bubblewrap namespace/systemd cgroup by default. See [deployment and parser provisioning](../../docs/DEPLOYMENT.md) for host requirements, hard limits, production configuration and the single-instance topology. A private PostgreSQL test service is separate from the SQLite local app.
