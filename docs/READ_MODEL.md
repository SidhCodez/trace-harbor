# Stored read model — M2 / M4 / M5 views

The canonical shapes are in `packages/contracts/schema.json`; TypeScript is generated from it. SQLite is the local store. A repository owns one JSON snapshot containing graph, counts, history, files and artifacts. SQLAlchemy commits replacement of that snapshot and job completion in the same transaction. Request handlers read stored data only; they never open an engine graph or invoke extraction.

The worker uses the public CLI and the explicitly approved private MCP subprocess transport under SEC-6. No engine-private imports, undocumented graph-file reader or Markdown table parser is used.

| Entity | Stored meaning and provenance |
|---|---|
| Repo | Wrapper ID/owner, canonical URL, clone branch/SHA, capture time, engine version and explicit `live`/`fixture` origin. `historyLimitKind` distinguishes clone depth from fixture commit count. Clone depth does not imply an exact total-commit cap. |
| Job | Durable wrapper lifecycle with observed clone/extract/export stages, server timestamps and sanitized error. Snapshot publication and completed state commit together. |
| Stats | `supportedSourceFiles` = exported File nodes; `sourceDefinitions` excludes the verified synthetic module scopes; `graphSymbolNodes` includes them. `commits` = all Commit nodes, counted separately from a limited recent list. Languages come from File nodes. |
| Inventory coverage | Legacy `unsupportedFiles` counts inventory paths absent from File nodes. Legacy file `supported` means a File node exists. Absence alone cannot distinguish unsupported language, an ignored path or missing parser coverage. Warnings state this explicitly; M3/M5 presentation states this uncertainty explicitly. |
| ConfidenceMix | Counts of all engine relationships, including history and omitted endpoints. Map counts can be smaller. Hotpath confidence counts cover incoming CALLS edges; distinct callers are counted separately. No composite score or invented confidence for untagged aggregates. |
| Node | Stable opaque ID from kind/business identity; kind, name, path, language, nullable centrality. Symbol kind and original line values are preserved. In the verified fixture, line zero means unknown. Entry-point status and structured centrality are unavailable. Extra File LOC/hash/role fields are not exposed by this view. |
| Edge | Stable web source/target IDs, relationship kind, confidence and evidence. Parallel relationships are retained. Engine table/offset identities are used only while mapping one export, never as web IDs. Missing code endpoints are omitted with a warning, while their confidence still contributes to global totals. |
| Hotpath | Symbol ID/name/path/language, distinct caller count, incoming CALLS confidence counts. Never relabel these as a PageRank or module score. |
| FileHistory | Availability/reason, engine touch count, engine author counts/share percentages, file-scoped bus factor, defect proximity/count when supplied, recent commits and explicit list truncation. Missing values remain null. Co-change neighbors retain confidence from graph relationships. |
| Archaeology | Full graph commit total, bounded recent commits and truncation, per-file history coverage, available file churn and co-change pairs. Global ownership shares/bus factor remain unavailable; no clusters or metrics are inferred. Partial file-history coverage is warned. |
| Commit | SHA, engine date, sanitized display author/message, and optional engine files-touched count. Missing author matches must not drop Commit nodes. No author email or email-derived identifier. |
| Author | Public display name with the engine's per-file count/share. Fixture graph grouping differs from Markdown contributor grouping, so those measurements are not combined. |
| Artifact | Required five Markdown reports plus optional ARCHITECTURE. Original safe bytes, engine version and analyzed commit. Legacy `generatedAt` denotes wrapper capture time or fixture capture day; `timestampSource` states which. It is not an exact timestamp reported by the engine. Emails/control characters are removed before storage with a warning; safe CRLF text is preserved. |

## Publication checks

The snapshot must pass JSON Schema and semantic checks before storage: unique identities, valid relationship/file/hotpath references, source/language/inventory count agreement, complete nonempty required artifact set, consistent artifact version/commit, and no unredacted email. Exported global confidence totals must agree with the actual exported relationship set. A bad snapshot fails the job and preserves the previous successful snapshot.

File history is exported for at most the first 100 sorted graph file paths; other files remain `not_exported`. A queried file with zero touches is `no_history_in_window`, not proof that it has never changed. Recent repository commits are limited independently to 1,000; `commitTotal` and `commitsTruncated` describe the difference. Graph export hard limits fail the job instead of silently publishing a purportedly complete graph.

## Compatibility and known coverage

M2 adds optional contract fields so existing stored snapshots and clients remain readable. New projections always populate them. Missing metadata in older stored snapshots remains unknown; it is not fabricated or backfilled. Reanalysis produces a new snapshot with current provenance. No database table migration was needed.

The saved fixture verifies Python File/Symbol data, CALLS, DEFINES, co-change and history relationships, plus a missing Module endpoint with an explicit warning. Endpoint/DbTable protocol variants, all other parsers and production PostgreSQL are not comprehensively validated by this fixture. These limits are not represented as full coverage.

## M4 bounded projections

The stored snapshot is unchanged. `/graph` projects the first requested nodes (default 300, API maximum 1,000) and up to 2,000 relationships whose endpoints are both in that subset. It returns `nodeLimit`, `edgeLimit`, full code-graph totals and a truncation flag. Files sort first, then names; uniform node size reflects the absence of structured centrality. The map's code-only relationship total must not be confused with the global confidence count that includes history.

`/node/{id}` pages outgoing/incoming IMPORTS and CALLS independently using `importsPage`, `dependentsPage` and `pageSize` (default 40, maximum 100). Both totals and actual clamped pages are returned. Its confidence mix covers all stored code edges touching the node, across every page and independently of canvas filters; a self-loop counts once. Both endpoints retain ownership checks, private cache validation and the existing 1 MiB response guard. No engine execution or database migration is involved.

## M5 evidence projections

`/file` adds `definitions` from actual outgoing DEFINES edges of the matching File node. The optional field preserves compatibility with stored FileDetail records. It does not infer missing edges from symbol membership or mutate the snapshot. Zero line values remain unknown locations.

`/hotpaths/{id}` returns symbol identity plus three independent relationship/commit pages, totals and actual clamped page numbers. History availability, unavailable reason, full file-touch total and recent-list completeness accompany the page; older missing completeness is null. Default API page size is 40, maximum 100; the UI requests 20. The containing-file commit list is never described as symbol-level history. Table lists default to 25 and clamp out-of-range pages after sorting/filtering.

Archaeology ranks the engine's covered file-touch totals; it does not reconstruct a complete time series from capped commit lists. Co-change pairs remain pairs. Per-file ownership and bus factor stay in Explorer. All displayed relationship tags come from stored edges; untagged aggregate/commit metadata uses a provenance explanation. Large arrays render bounded client pages, while transport retains the existing 1 MiB safe error guard and upstream export bounds.

## M6 artifacts and generated editor files

Optional `shimExport` contains `files[{path, content}]`, `skippedExisting`, `missing`, `capturedAt`, `engineVersion` and `source` (`worker` or `fixture_probe`). The path enum is the ten shims documented by forensic-deepdive 0.10.0. The three inventory groups are disjoint and exhaustive; file identities are unique, contents are nonempty and bounded to 64 KiB UTF-8 each, and the version matches the snapshot. Existing privacy checks apply. Preexisting instructions are deliberately omitted because the engine writes shims only if absent.

Missing `shimExport` in older records means uncaptured provenance. `GET /repo/{id}/artifacts` returns the shared `ArtifactBundle` manifest without file content. The ZIP contains the stored reports at `docs/codebase/*.md`, newly generated editor files at engine-relative paths, and `trace-harbor-manifest.json`. It never reads a workdir or runs the engine. Every route checks ownership. The manifest exposes partial, skipped and fixture-probe provenance; the archive uses private/no-store caching.

The ZIP path change from M2's root-level reports is intentional: generated shim references require the engine's directory layout. Copies remain exact stored AGENT_BRIEF text; rendering a confidence token as a badge does not alter stored text. `timestampSource` controls the displayed capture label. No exact engine generation timestamp is invented.
