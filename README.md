# Trace Harbor

A web platform layer for [forensic-deepdive](https://github.com/Dhevenddra/forensic-deepdive). The extraction and graph analysis engine is the upstream Apache-2.0 project by Dhevenddra. Our contribution is the FastAPI web platform and React interface. Upstream source is unchanged; its LICENSE and NOTICE are retained verbatim at the root.

**Accepted milestones: M-1, M0, M1, M2, M3, M4, M5 and M6 (8 of 10).** The engine contract, foundations, local runner, stored read model, Landing, Status, Overview, Architecture Map, Hotpaths, Archaeology and Explorer are verified. AI Brief/Mental Model, exact-text copy and the generated-file bundle are also verified. Work proceeds one milestone at a time with one agent. See [milestone status](docs/MILESTONE_STATUS.md).

The current visual direction is the dark constellation reference in [DESIGN.md](DESIGN.md): black canvas, local Inter, violet actions and an original rotating 3D particle brain. See the [design migration report](docs/DESIGN_MIGRATION_REPORT.md). M4 through M6 preserve this design and the hero animation.

The platform lives on `main`. Completed milestones are committed individually after validation. The old static prelaunch and its planning archive have been removed; only the current platform documentation is retained. The optional `forensic-deepdive/` checkout is a local reference only and is ignored by Git; runtime installation uses the exact published version in `apps/api/requirements.txt`.

Start the local app with Node 24, Python 3.12, `uv`, Git, Bubblewrap and a Linux systemd user manager:

```sh
npm run setup:local
apps/api/.venv/bin/python scripts/prewarm-parsers.py
npm run dev:all
```

Parser provisioning is needed only once per version; the script refuses to overwrite an existing cache.

Open **http://127.0.0.1:5173**, choose **Sign in → Continue locally**, and paste a public GitHub repository URL. Local sessions are limited to loopback development; GitHub OAuth needs separate credentials. Ctrl-C stops both services. SQLite is the local default; no PostgreSQL service is needed for this handoff.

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

- [Engine findings and V1–V12](docs/ENGINE_CONTRACT.md)
- [Corrected read model](docs/READ_MODEL.md)
- [Decisions](docs/DECISIONS.md)
- [Fixture evidence](fixtures/README.md)
- [M0 validation and next actions](docs/M0_REPORT.md)
- [M1 completion report and local testing](docs/M1_REPORT.md)
- [M2 read-model verification](docs/M2_REPORT.md)
- [M3 browser acceptance and local handoff](docs/M3_REPORT.md)
- [M4 Architecture Map acceptance and local handoff](docs/M4_REPORT.md)
- [M5 evidence views and BrowserSkill verification](docs/M5_REPORT.md)
- [M6 AI Brief and artifact delivery](docs/M6_REPORT.md)
- [M7 hardening and remaining OAuth acceptance](docs/M7_REPORT.md)
- [Deployment and parser provisioning](docs/DEPLOYMENT.md)

The worker uses the public CLI and the user-approved private MCP subprocess transport under SEC-6. M7 adds real Linux isolation, read-only parser prewarming, single-process database ownership, OAuth response/state/session checks and a tested PostgreSQL path. Local tests passed; live GitHub OAuth still requires the user's app credentials and browser consent. See the [M7 report](docs/M7_REPORT.md) for evidence and deployment boundaries. The app remains on SQLite locally, with no public production deployment claimed.
