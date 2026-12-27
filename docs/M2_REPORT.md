# M2 — Read model and ETL

Completed locally on 2026-12-27 with one agent. The acceptance path is verified: engine output becomes an owner-scoped, atomically stored read model, and the running summary endpoint matches independently recorded fixture values. M3 was not started.

## Result

The existing snapshot design is retained. Public CLI/MCP output is projected into graph, stats, confidence, hotpaths, file/history and artifact data. JSON Schema plus semantic validation runs before snapshot replacement and job completion commit together. Every read endpoint serves stored results, without executing the engine.

Corrections made in this milestone:

- Full Commit-node totals are independent of recent-list limits. Optional author lookup preserves commits with missing author relationships.
- Symbol kind/line values, commit files-touched counts, engine defect metrics, unavailable-history reasons, coverage and truncation are retained. Unknown metrics stay null.
- Required artifacts are the five contract reports; ARCHITECTURE is optional. Safe bytes are preserved; necessary privacy/control-character redaction produces a warning.
- Artifact engine version, analyzed commit and capture-time provenance travel together. Fixture capture dates no longer imply a fabricated precise midnight timestamp.
- Invalid references, duplicate identities, inconsistent totals, missing/empty reports, inconsistent report metadata and unredacted emails cannot be published.

Main files: `apps/api/src/trace_harbor_api/{engine,snapshot,jobs}.py`, shared `packages/contracts/schema.json` and generated types, API tests, and `scripts/smoke_m2.py`. No UI styles or upstream source were changed. New contract fields are optional for legacy-record compatibility; new snapshots populate them.

## Fixture acceptance matrix

| Data | Expected saved evidence | Verified stored result |
|---|---|---|
| Sources | 2 Python files; 3 definitions; 5 Symbol nodes | Exact match |
| Inventory | One `.xyz` path outside exported File nodes | Preserved separately; no invented symbols/history |
| History | 3 Commit nodes | Summary and stored history match |
| Confidence | 16 EXTRACTED, 1 INFERRED, 0 AMBIGUOUS | Exact match across 17 total relationships |
| Code graph | 2 File + 5 Symbol nodes; 5 DEFINES, 1 CALLS, 1 CO_CHANGES_WITH | Exact match; omitted Module endpoint explicitly warned |
| Hotpath | `greet`, one distinct caller, one EXTRACTED incoming call | Exact match with saved context/HOTPATHS evidence |
| File ownership | helpers.py: 3 touches, engine bus factor 1, 100% share | Exact match; no global ownership invented |
| Defects | Engine reports 0.0 proximity and 0 defect commits | Zeros preserved; unqueried file fields remain null |
| Co-change | helpers.py ↔ main.py, 3 shared commits, INFERRED | Exact match |
| Coverage | History captured for helpers.py only | Queried 1 / graph files 2, partial warning; main.py remains not_exported |
| Artifacts | Five reports plus ARCHITECTURE | All six byte-identical through JSON and ZIP for the safe saved fixture |

The fixture intentionally omits an imported Module node and cannot prove all engine variants. Global confidence includes relationships outside the rendered code view. A missing File node is not sufficient evidence that the language is unsupported.

## Transaction and real-engine verification

An event-controlled test holds reanalysis at export while summary, file and artifact endpoints continue returning the complete old snapshot. After release they expose the new generation, changed commit/artifact metadata and changed file set together. A third, schema-valid but semantically broken generation fails and preserves the previous results. Restarted application instances return the same persisted snapshot. ETags invalidate on replacement.

The installed real engine ran on an authored two-revision Python repository: **1 source file, 2 definitions, 3 Symbol nodes, 2 commits and 8 EXTRACTED relationships**. With recent-list cap deliberately set to 1, the stored total remained 2 and truncation was explicit. Export succeeded after removal of optional ARCHITECTURE. No repository code was executed.

## Validation

| Check | Result |
|---|---|
| Backend suite including real engine | 71 passed |
| Default offline suite after marker split | 70 passed; one opt-in engine integration deselected |
| Ruff / strict mypy | Passed; 11 source files checked |
| `npm run check` | Passed: contract drift, frontend lint/types, 20 tests, production build |
| `npm run smoke:m2` | Passed against running local API; smoke accounts/results removed |
| Remote CI / browser design acceptance | Not claimed |

Reproduce from the repository root:

```sh
apps/api/.venv/bin/pytest -c apps/api/pyproject.toml apps/api/tests
apps/api/.venv/bin/pytest -c apps/api/pyproject.toml -m engine apps/api/tests/test_engine.py
npm run check
npm run dev:all
# In another terminal:
npm run smoke:m2
```

The installed-engine run encountered a slow first-use parser download before passing. The dependency documents [on-demand parser downloads and caching](https://raw.githubusercontent.com/kreuzberg-dev/tree-sitter-language-pack/v1.8.1/packages/python/README.md). It is therefore explicitly selected, separate from routine fixture tests. Deployment parser prewarming remains hardening work. Existing Starlette deprecation and bundler directive warnings remain non-blocking.

## Review

**Standards:** resolved missing consistency checks and ambiguous metadata provenance; public contracts, owner filtering, privacy, confidence scope and atomic storage retained. Zero remaining M2-blocking findings.

**Spec:** corrected full totals versus bounded lists, preserved verified history fields, verified successful/failed replacement, and restored the five-report requirement. Zero remaining M2-blocking findings.

Architecture skill output: `/tmp/architecture-review-m2-20261227-145414.html`. Selected the two targeted candidates; deferred a speculative table redesign. Both review axes were performed by the same agent per user preference.

## Handoff and limits

The app remains running at **http://127.0.0.1:5173**. Choose **Sign in → Continue locally → Explore the saved example** to inspect the verified dataset.

SQLite is the accepted local target; PostgreSQL/OAuth and production isolation remain M7. Protocol-node variants and other language parsers need broader fixtures. Generated shims and UI presentation remain their respective milestones. Existing UI text must consume the new coverage/limit-kind/capture-time semantics during M3/M5/M6; current frontend tests do not establish visual or browser acceptance.

Next: **M3 — Landing, extraction status and overview**, including the design skill, real polling/navigation and browser accessibility/responsive checks. Stop here until that milestone is selected.
