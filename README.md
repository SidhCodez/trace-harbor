# Trace Harbor

A web platform layer powered by repo-clone. The extraction and graph analysis engine is repo-clone. Our contribution is the FastAPI web platform and React interface.

**Completed milestones: M-1, M0, M1, M2, M3, M4, M5, M6, M7 and M8 (10 of 10).** The engine contract, foundations, local runner, stored read model, Landing, Status, Overview, Architecture Map, Hotpaths, Archaeology, Explorer, AI Brief/Mental Model, artifact delivery, hardening and upstream engine proposals are complete. Live GitHub OAuth consent and public repository listing were verified locally; no public deployment is claimed. Work proceeds one milestone at a time with one agent.

The current visual direction is the dark constellation reference in [DESIGN.md](DESIGN.md): black canvas, local Inter, violet actions and an original rotating 3D particle brain. M4 through M6 preserve this design and the hero animation.

The platform lives on `main`. Completed milestones are committed individually after validation. The old static prelaunch and its planning archive have been removed. Operational and milestone documentation is kept locally and ignored from Git; root `README.md` and [DESIGN.md](DESIGN.md) remain tracked. Runtime installation uses the pinned dependencies in `apps/api/requirements.txt`.

## Local development

Start the local app with Node 24, Python 3.12, `uv`, Git, Bubblewrap and a Linux systemd user manager:

```sh
npm run setup:local
apps/api/.venv/bin/python scripts/prewarm-parsers.py
npm run dev:all
```

Parser provisioning is needed only once per version; the script refuses to overwrite an existing cache.

Open **http://127.0.0.1:5173**, choose **Sign in → Continue locally**, and paste a public GitHub repository URL. Local sessions are limited to loopback development; GitHub OAuth needs separate credentials. Ctrl-C stops both services. SQLite is the local default; no PostgreSQL service is needed for this handoff.

For local GitHub OAuth, add the client ID/secret to the ignored `apps/api/.env` and register `http://127.0.0.1:5173/api/auth/github/callback`. The local supervisor supplies the matching frontend/callback URLs and session secret. Never commit credentials.

Verification commands, from another terminal:

```sh
npm run smoke:m1
npm run smoke:m2
npm run check
npx playwright install chromium
npm run test:browser:production
apps/api/.venv/bin/ruff check apps/api
apps/api/.venv/bin/mypy --config-file apps/api/pyproject.toml apps/api/src
apps/api/.venv/bin/pytest -c apps/api/pyproject.toml apps/api/tests
```

Node 24 and Python 3.12 are used in CI. npm's root lockfile is authoritative. Installation and the explicitly invoked `smoke:m1` GitHub check need network. Default backend tests use saved/crafted outputs without extraction or a live clone. Select `pytest -c apps/api/pyproject.toml -m engine apps/api/tests/test_engine.py` with the API environment for the separate installed-engine check, which may need parser downloads. Offline browser tests use intercepted saved responses and one worker. `npm run test:browser:live` explicitly runs the real GitHub/engine journey against the running local app and deletes its test account. Fonts are bundled locally. `npm run build` compiles all TypeScript including both adapted EvilCharts variants.

## Vercel deployment

Vercel hosts only the static Vite frontend from `apps/web/dist`; the FastAPI API and bounded worker must run on a separate Linux host with Python, Git and Linux worker isolation. The repository root `vercel.json` builds the frontend, and `api/[...path].js` proxies same-origin `/api/*` requests to the separately hosted API.

1. In Vercel, keep the project **Root Directory** at the repository root (not `apps/web`).
2. Deploy the FastAPI API separately using the environment variables in `apps/api/.env.example` and the deployment examples in `deploy/`. Set `FRONTEND_URL` to the Vercel deployment origin and `GITHUB_CALLBACK_URL` to `<origin>/api/auth/github/callback`.
3. In Vercel Project Settings → Environment Variables, set `TRACE_HARBOR_API_ORIGIN` to the API's HTTPS origin (no path or credentials), then redeploy. If the upstream is a tunnel that requires its own hostname, also set `TRACE_HARBOR_API_PRESERVE_HOST=false` and have the tunnel send your Vercel hostname to the API (for `cloudflared`: `--http-host-header <vercel-domain>`).
4. In the GitHub OAuth App, set the callback URL to `https://<vercel-domain>/api/auth/github/callback`. Keep the OAuth client secret on the API host only; never add it to Vercel or any `VITE_` variable.

Without `TRACE_HARBOR_API_ORIGIN`, `/api/session` returns a JSON `503 API_NOT_CONFIGURED` response and the UI shows an explanatory connection error. The SPA rewrite excludes `/api/*` so HTML is never returned in place of an API response. Vercel environment variables beginning with `VITE_` are embedded in the public browser bundle; only publish non-secret values there.

The worker uses the public CLI and the user-approved private MCP subprocess transport under SEC-6. M7 adds real Linux isolation, read-only parser prewarming, single-process database ownership, OAuth response/state/session checks and a tested PostgreSQL path. Local tests and live GitHub OAuth consent/repository listing passed; no public deployment is claimed. The app remains on SQLite locally. Not every hosted topology has been validated; see the deployment documentation in the local working tree.
