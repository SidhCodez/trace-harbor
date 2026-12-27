# Running and operating Trace Harbor

The verified development endpoint is `http://127.0.0.1:5173`; run `npm run dev:all`. SQLite is the local default. For GitHub OAuth, create `apps/api/.env` with the client ID/secret and register `http://127.0.0.1:5173/api/auth/github/callback`. The supervisor retains its session secret in ignored `.local/session-secret`. Credentials never belong in Git, screenshots or chat. Restart the API after editing configuration.

## Isolation and parser provisioning

The default `WORKER_ISOLATION=linux` requires a non-root Linux account, Bubblewrap, cgroup v2 and a running systemd user manager with memory/CPU/PID controllers. A worker runs in a disposable mount/PID/user namespace within a systemd scope. Failure to create it fails the job; there is no automatic unsandboxed fallback. The host's `/usr`, Python runtime and exact wrapper/contracts directories are read-only. Database, configuration, home, host temporary files and credentials are not mounted. Repository code, hooks, submodules and generated editor files are never executed.

Default whole-job ceilings are 2 GiB memory, no swap, 512 MiB temporary disk, 200% CPU quota, 64 tasks and 600 seconds. `WORKER_MEMORY_MB`, `WORKER_DISK_MB`, `WORKER_CPU_PERCENT`, `WORKER_TASKS` and `WORKER_WALL_SECONDS` configure bounded values. Existing stage limits, clone depth 100, 128 MiB repository limit, 2,000 input files, bounded exports and output limits remain. A private stdio MCP subprocess lives only inside that scope. Cancellation stops the complete scope and discards its temporary filesystem. These controls use [systemd resource limits](https://www.freedesktop.org/software/systemd/man/latest/systemd.resource-control.html).

Network access is required for public GitHub cloning. The namespace does not provide an egress allowlist; configure host network policy separately if required by the deployment environment. Do not describe this as an air gap. The read-only cache avoids parser downloads during warmed extraction:

```sh
apps/api/.venv/bin/python scripts/prewarm-parsers.py
apps/api/.venv/bin/pytest -c apps/api/pyproject.toml -m sandbox apps/api/tests/test_sandbox.py
```

The provisioner calls the dependency's public `get_parser` API for the nine engine languages plus TSX. It creates `.local/parser-cache-1.8.1` atomically; use an absolute `PARSER_CACHE` path to provision another location. It refuses to overwrite an existing cache. Production startup requires its versioned readiness metadata. Workers mount this cache read-only at a fixed path; they never inspect private engine cache layouts. See the [dependency's versioned configuration documentation](https://raw.githubusercontent.com/kreuzberg-dev/tree-sitter-language-pack/v1.8.1/docs/guides/configuration.md). Empty-source parser loading verifies provisioning, not the engine's semantic coverage of every language.

`WORKER_ISOLATION=local` is an explicit development-only option using the earlier per-process limits. Hosted startup rejects it. Use Linux isolation for acceptance and user repositories.

## Hosted topology

Use one dedicated unprivileged account and **one API process** per database. The API contains one durable queue consumer. Startup obtains a SQLite file lock or PostgreSQL advisory lock before recovery; another instance fails startup. This is a single-instance topology, not horizontal scaling or failover. Rate limits are process-local and reset on restart; daily quotas persist. If the PostgreSQL lock connection is lost, restart the single service before any replacement instance; do not use automatic multi-instance failover.

Provision Node 24, Python 3.12, Git, Bubblewrap and the systemd user manager through the host's normal package management. Run `npm ci`, install the pinned Python requirements, build the SPA and provision parsers before starting. Set `LOCAL_MODE=false`, a strong persistent `SESSION_SECRET`, GitHub credentials, a PostgreSQL `DATABASE_URL`, and same-origin HTTPS `FRONTEND_URL`/`GITHUB_CALLBACK_URL`. Protect the environment file with mode 0600 outside the served directory. PostgreSQL creation initializes the current schema; future schema changes need migrations. Take encrypted database backups according to the host policy; removing a user deletes live application data, not historical backups.

`deploy/trace-harbor.service.example` is a user-service template. `deploy/Caddyfile.example` serves only `apps/web/dist`, strips `/api` before proxying and preserves the browser Host. It follows [Caddy's documented SPA pattern](https://caddyserver.com/docs/caddyfile/patterns#single-page-apps-spas). Replace domain/paths, validate both configurations and provision TLS before use. The examples have not been deployed to a public host. Trust forwarded headers only from the loopback proxy; never expose port 8000 publicly or enable access logs containing OAuth callbacks.

The production frontend policy permits inline styles needed by React Flow/charts, local scripts/fonts/workers and GitHub avatar images. No arbitrary scripts, embedding, objects or external font CDN are permitted. Validate the CSP with your final proxy and browser before launch.

The repository root `vercel.json` builds only the static SPA from `apps/web/dist` with SPA rewrites. It does not deploy the FastAPI worker or provide an `/api` backend; a Vercel frontend requires a separate API host and same-origin proxy for OAuth and analysis requests.

## Database acceptance and operations

The opt-in PostgreSQL test creates and removes a uniquely named test schema, exercises atomic publication/reanalysis rollback, owner isolation, restart persistence, process ownership and account deletion. Supply only a disposable test database:

```sh
TEST_POSTGRES_URL=postgresql+psycopg://USER@localhost/TEST_DB apps/api/.venv/bin/pytest -c apps/api/pyproject.toml -m postgres apps/api/tests/test_postgres.py
```

CI provisions its own PostgreSQL service. Kernel sandbox checks run on a suitable Linux host; they are not silently represented by mocked tests. Routine tests require neither live cloning nor provider credentials. Live OAuth acceptance needs an actual OAuth app, browser consent, session callback and repository-list verification; mocked provider responses cannot establish that external result.
