# Engine contract verification — M-1

Verified 2026-12-27 against the published `forensic-deepdive==0.10.0` wheel with `mcp==1.30.0` (constrained `<2`), Python 3.12.16, real-ladybug 0.15.3. Upstream clone at `ddef84f6bcbaa7ab35fbf0a53b5fb7be9ca21f10` was not changed. Its README was already deleted in the working tree; inspected with `git show HEAD:README.md`. Its private modules and agent rules were not used.

## Invocation

`forensic extract` requires a **local path**, not a GitHub URL. Verification commands (temporary directories outside apps):

```sh
git -c core.hooksPath=/dev/null clone --depth 20 --no-recurse-submodules https://github.com/octocat/Hello-World /tmp/trace-harbor-m1-evidence/hello-world
timeout 180 forensic extract /tmp/trace-harbor-m1-evidence/hello-world --timings
timeout 180 forensic extract /tmp/trace-harbor-m1-evidence/tiny --workers 1 --timings
timeout 180 forensic extract /tmp/trace-harbor-m1-evidence/tiny --workers 1 --timings --force
```

The absolute executable used was `/tmp/trace-harbor-m0-venv/bin/forensic`, installed from PyPI into an isolated temporary environment. No optional LLM, semantic, Graphiti, legacy-repomix or local-model flags were used. Repo source was never executed. These are exploration commands, not a production sandbox implementation.

Hello-World commit: `7fd1a60b01f91b314f59955a4e4d4e80d8edf11d`. Its README-only content produces **0 supported source files**, no call graph, and 2 non-merge history commits. A second, locally authored Python fixture supplies nonempty structured data (2 source files, 3 definitions, 3 commits). Both successful extractions produced all five artifacts, `ARCHITECTURE.md`, the graph, and generated editor shims. Shims were not executed or shipped as app instructions.

## Observed output

- `<repo>/docs/codebase/{MAP,HOTPATHS,ARCHAEOLOGY,MENTAL_MODEL,AGENT_BRIEF}.md`, plus `ARCHITECTURE.md`.
- `<repo>/.deepdive/graph.lbug`: binary LadybugDB, 2,330,624 bytes for Hello-World; 5,992,448 bytes for the Python fixture after repeated extraction. Do not parse its binary layout or import engine internals.
- `forensic query` is a **substring search of Markdown**, not Cypher/JSON export. No bulk JSON export flag appears in `extract --help`.
- Public MCP `query_tool` returns `{cypher, rows, row_count}` in `structuredContent` (also JSON text). Rows are positional arrays. Nodes include business keys and engine-local `_ID`/`_LABEL`; relationships include `_SRC`, `_DST`, `_LABEL`, confidence, evidence, via, frequency, endpoint. Do not persist internal offsets as durable web IDs.
- MCP discovery exposes names suffixed `_tool`, including `query_tool`, `context_tool`, and `archaeology_tool`. Inputs are saved in `fixtures/contract/tools.json`.
- Only the local M-1 probe launched `forensic serve --repo <temporary fixture>` through the public MCP SDK. No engine module imports. SEC-6 still prohibits MCP in the deployed web environment. **M2 structured ETL requires an upstream extraction/export CLI contract or an explicit policy decision**. Do not work around this by reading private database internals or parsing structured fields out of Markdown.
- Saved JSON is a sanitized inspection snapshot, not a production ETL adapter. The raw graph contains author identities, so it is intentionally not committed. Graph metadata and public-tool output provide reproducible evidence without storing author emails.

## V1–V12

| Item | Observed evidence | Decision |
|---|---|---|
| V1 phases | `--timings` help says “after the summary”; stdout gives final inventory/parse/static/history/contracts/build_graph/emit timings, not documented live events. | Worker can report clone and extraction lifecycle. Internal stages remain working/pending until completion; no invented per-phase activity or percentage. |
| V2 hotpaths | HOTPATHS lists `Symbol`, `Defined in`, `Callers`, `Confidence mix`. `greet` has 1 distinct caller, 1 EXTRACTED call. | Rename Module to Symbol and primary score to distinct callers. PageRank is a separate **file** metric. |
| V3 entry points | MENTAL_MODEL lists `src/main.py` as a filename-based **INFERRED** likely entry point; File/Symbol JSON has no entry-point field. | Hide map entry badges/filter pending structured export. Preserve the prose in the artifact viewer. |
| V4 centrality | MAP/HOTPATHS expose file PageRank 0.6491 and 0.3509; File/Symbol JSON contains no centrality. | Nullable metric; uniform map sizes until exported. Never substitute caller count for PageRank. |
| V5 time series | Commit JSON has ISO `date`; TOUCHED_BY_COMMIT connects both files to three dated commits. | Data supports counts of file-touch commits over the analyzed window. Do not label as lines changed. Runtime transport remains blocked by SEC-6. |
| V6 ownership | Per-file `archaeology_tool` emits authors `{name, commits, share_pct}`, `bus_factor`; Markdown emits repository contributor shares. No repo-global bus factor observed. | File-scoped bus factor only; repo card removed. Keep author/source scope explicit, do not recalculate engine percentages. |
| V7 co-change | CO_CHANGES_WITH has INFERRED confidence and `frequency:3`; tool emits `co_change_cluster` list of `{file,shared_commits}`; HOTPATHS has pairs. | Render co-change neighbors/pairs with shared-commit count. Do not claim global disjoint clusters or “always modified together.” |
| V8 history | `archaeology_tool` and `context_tool` return three recent commits with sha/date/author/message. Unsupported notes file is absent from graph. | Add explicit availability/window metadata; missing coverage means “Not analyzed for history.” Empty is not proof of no history. |
| V9 rules | AGENT_BRIEF rules end with literal backticked `[EXTRACTED]` / `[INFERRED]`. MENTAL_MODEL often gives section-level confidence. | Safe Markdown as written is the initial rendering contract; do not invent per-line tags or fragile parsers. |
| V10 rerun | Forced repeat exit 0; all six Markdown files byte-identical. Snapshot in `fixtures/contract/reanalysis.json`. | Supported for this unchanged fixture. Changed-input convergence and crash recovery still need M1/M2 checks; not a universal guarantee. |
| V11 limits | CLI has workers/output/force/stage/timings, no repo bytes/file count/history-depth cap. | Bound clone depth and worker CPU/memory/disk/time externally. Record actual history window and truncation. |
| V12 languages | README documents Python, C, Dart, Swift, TypeScript, JavaScript, Java, Go, Rust. Python fixture parsed; `.xyz` absent from File graph; Hello-World has zero source files despite README history. | Supported source counts are not all repo files. Worker inventory must preserve unsupported files honestly. Other eight parsers not empirically exercised in this run. |

## Corrected data semantics

The corrected entity table is in root AGENTS.md §5.1 and `docs/READ_MODEL.md`.

The tiny fixture has **5 graph Symbol nodes** but **3 source definitions**: two extra synthetic module scopes (`kind: module`, IDs beginning `module:`). Its CLI “Graph 2 files · 1 edges” describes the file dependency graph, whereas the persistent graph contains **17 relationships: 16 EXTRACTED, 1 INFERRED, 0 AMBIGUOUS**. Confidence mix must state which relationship set is counted.

Two intentionally synthetic author names share one identity in the fixture. Graph authors coalesce by identity (one Author, file tool reports 100% ownership); Markdown contributors group names (two names, 66.7%/33.3%). Preserve provenance; do not splice the two measurements. Raw identities are not part of web contracts or saved fixture JSON.

Cold Python parsing took about 26 seconds and warmed the language-pack cache; repeat extraction was much faster. Deployment should prewarm parser dependencies and verify offline operation separately. Network-free UI unit tests do not run the engine.

## Follow-up proposal (not sent upstream)

Request a versioned `forensic export --format json` public command, providing bounded/paginated nodes and edges with stable IDs, definition-vs-synthetic counts, file PageRank, likely-entry confidence, scoped history availability/window and author aggregates without emails. Request documented progress events separately. This is a local proposal only; no issue or message was published.
