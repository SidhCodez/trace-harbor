# Browser fixture

`summary.json` was captured from the running API's `/repo/{id}/summary` after importing the existing tiny Python engine fixture. Only the account-specific repo ID was replaced with `fixture-repo`. Engine output remains unchanged: 2 source files, 3 definitions, 5 graph symbols, 3 commits, 16 extracted relationships, 1 inferred relationship, 0 ambiguous relationships. See `../tiny/` and `docs/M2_REPORT.md` for provenance.

Browser tests serve this saved response through request interception; they never fall through to a developer's API. Job states and HTTP failures are explicitly test-only scenarios, not fabricated application data. The separate `@live` browser test uses real GitHub clone/extraction and deletes its own local account afterwards.

M4 adds `graph.json` and `nodes.json`, projected by the web read-model functions from `load_fixture_snapshot()` and compared exactly with the running HTTP API. The graph has 7 nodes (2 Files, 5 Symbols) and 7 code relationships (5 DEFINES, 1 CALLS, 1 CO_CHANGES_WITH): 6 EXTRACTED, 1 INFERRED, 0 AMBIGUOUS. These are a subset of the global 17 relationships, which also include history. `nodes.json` maps stable node IDs to their first-page detail responses; the main symbol calls `src/helpers.py::greet` with EXTRACTED confidence.

The browser suite explicitly constructs synthetic ambiguous alternatives, a 620-node tree, and 45-row relationship lists to exercise filters, bounds and pagination. They are test scenarios only, never imported into the demo or represented as engine evidence. Default API graph bounds are 300 nodes / 2,000 edges; detail pages default to 40 rows per direction.

M5 adds `evidence.json`: hotpath list/detail, archaeology, lazy tree children and all three file details. It is projected from the same `load_fixture_snapshot()` saved engine evidence with no network/extraction. Backend tests compare every response exactly. Helpers has three EXTRACTED DEFINES edges, three file touches, one author at 100% and file-scoped bus factor 1. Main has no per-file history export, but retains its INFERRED co-change neighbor. notes.xyz has no exported File node; language support cannot be diagnosed from that alone.

M5 browser stress cases explicitly generate 1,000 symbols, uncertain/missing definition tags, 45 callers/pairs/commits, clone-depth/legacy states and request failures. They are test-only scenarios. The real Brave BrowserSkill checks instead read the local API's saved fixture without injecting success data; a separately labeled task-local blocked GET tests error recovery.
