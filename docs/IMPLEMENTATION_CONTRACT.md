# Active implementation contract — M1–M7

User explicitly allowed private public-MCP export in the worker on 2026-12-27. No network MCP listener; stop subprocess after export. No upstream source changes. React 19/Vite remain locked; the dark constellation contract in DESIGN.md supersedes Slush. The latest working mode is one selected milestone and one agent per task; implementation here is not blanket acceptance of later milestones.

## Shared JSON payloads (camelCase)

API base `/api` via Vite proxy to localhost:8000. FastAPI routes themselves are unprefixed. Session via HttpOnly cookie. All repository routes owner-filtered. Local loopback development mode offers explicit local testing session plus saved fixture import; GitHub OAuth configured separately, no pretend GitHub auth.

- GET /session -> {user: {id,login,avatarUrl:string|null}|null, githubConfigured:boolean, localMode:boolean}
- POST /auth/local -> session response (loopback dev only)
- GET /auth/github -> redirect; GET /auth/github/callback; POST /auth/logout -> {ok:true}
- DELETE /account -> {ok:true}; DELETE /repo/{id} -> {ok:true}
- POST /demo -> {repoId} (imports saved real tiny-engine fixture with origin:'fixture')
- POST /analyze body {url} -> HTTP 202 {jobId,repoId}; POST /repo/{id}/reanalyze same result
- GET /job/{id} -> Job
- GET /jobs/recent?page=1&pageSize=20 -> {items:Job[],total,page,pageSize}
- GET /github/repos?page=1&pageSize=20 -> {items:{id,name,fullName,url,description:string|null}[],total,page,pageSize}
- GET /repo/{id}/summary -> {repo:Repo,stats:Stats,confidence:ConfidenceCounts,topHotpaths:Hotpath[],warnings:string[]}
- GET /repo/{id}/graph?limit=300 -> {nodes:GraphNode[],edges:GraphEdge[],nodeLimit,edgeLimit,totalNodes,totalEdges,truncated:boolean}; limit 1–1,000, edges capped at 2,000
- GET /repo/{id}/node/{nodeId}?importsPage=1&dependentsPage=1&pageSize=40 -> {node:GraphNode,imports:Relationship[],dependents:Relationship[],importsTotal,dependentsTotal,importsPage,dependentsPage,pageSize,confidence:ConfidenceCounts}; independent pages 1–10,000, pageSize 1–100
- GET /repo/{id}/hotpaths?page=1&pageSize=25&sort=callers&language= -> {items:Hotpath[],total,page,pageSize}
- GET /repo/{id}/hotpaths/{rowId}?callersPage=1&calleesPage=1&commitsPage=1&pageSize=40 -> HotpathDetail; independent pages 1–10,000, pageSize 1–100; returns symbol identity, each list/total/actual page, and history availability/total/list completeness
- GET /repo/{id}/archaeology -> Archaeology
- GET /repo/{id}/files?parent= -> {items:FileEntry[]}; direct children only, lazily loaded
- GET /repo/{id}/file?path= -> FileDetail
- GET /repo/{id}/artifacts/{name} -> Artifact
- GET /repo/{id}/artifacts.zip -> ZIP original artifacts (+ available generated shims only if safe)

Repo {id,url,owner,name,defaultBranch,analyzedCommit,analyzedAt,engineVersion,origin:'live'|'fixture',historyLimit:number,historyTruncated:boolean}
Job {id,repoId,repoName,url,state:'queued'|'running'|'completed'|'failed'|'cancelled',steps:{key,label,state:'pending'|'active'|'done'|'failed'}[],startedAt:string|null,finishedAt:string|null,elapsedSeconds:number,error:{code,message,hint}|null}
Stats {supportedSourceFiles:number,sourceDefinitions:number,graphSymbolNodes:number,commits:number,languages:{name,count}[],unsupportedFiles:number}
ConfidenceCounts {EXTRACTED:number,INFERRED:number,AMBIGUOUS:number}
GraphNode {id,kind,name,path:string|null,language:string|null,centrality:number|null}; IDs URL-safe opaque or encoded client-side.
GraphEdge {id,source,target,kind,confidence:'EXTRACTED'|'INFERRED'|'AMBIGUOUS',evidence:string|null}
Relationship {nodeId,name,path:string|null,kind,confidence}
Hotpath {id,name,path,language,callers:number,confidence:ConfidenceCounts}
Commit {sha,date,author,message}
AuthorShare {name,commits:number,sharePercent:number}
FileHistory {available:boolean,totalCommits:number,authors:AuthorShare[],busFactor:number|null,coChanges:{path,sharedCommits:number,confidence}[],commits:Commit[]}
Archaeology {available:boolean,historyLimit:number,historyTruncated:boolean,churn:{path,commits:number}[],authors:AuthorShare[],commits:Commit[],coChanges:{source,target,sharedCommits:number,confidence}[],warnings:string[]}; no global bus factor.
FileEntry {path,name,kind:'file'|'directory',supported:boolean}
FileDetail {path,language:string|null,supported:boolean,symbols:GraphNode[],imports:Relationship[],dependents:Relationship[],history:FileHistory}
Artifact {name,markdown,generatedAt,engineVersion}

M2 additive fields (optional for old-record compatibility, populated by new projections): Repo.historyLimitKind (`clone_depth` or `fixture_commits`); GraphNode.symbolKind/lineStart/lineEnd; Commit.filesTouchedCount; FileHistory.unavailableReason/defectProximity/defectCommits/recentCommitsTruncated; Archaeology.commitTotal/commitsTruncated/fileHistoryCoverage; Artifact.timestampSource/analyzedCommit. `generatedAt` is a legacy capture-time name, not an engine-reported precise timestamp. `unsupportedFiles`/`supported` describe File-node representation, not a definitive language-support diagnosis. Canonical shapes and descriptions live in schema.json; full semantics in READ_MODEL.md.

## Engine/backend integration seam

`engine.py`: async `analyze_repository(url: str, progress: Callable[[str], Awaitable[None]]) -> dict[str, Any]`. Progress keys `clone`, `extract`, `export`; no fabricated engine subphases. Raise `EngineError(code,message,hint)` for sanitized failure. Worker catches any unexpected error without storing repo content.

M1 admission: public `https://github.com/<owner>/<repo>` only, components 1–100 characters from letters/digits/dot/dash/underscore; `.` and `..` components rejected. API and worker use the same validator. Invalid URLs return 422 before enqueue; active-job conflicts return 409; daily quota returns 429. A missing/private repository fails asynchronously with sanitized clone guidance. Each subprocess has a disposable home; the operator's engine registry is not read or edited. Run one API process for the current local queue implementation.

`snapshot.py`: `load_fixture_snapshot() -> dict[str,Any]`, `build_snapshot(...)` internal for ETL. Snapshot is {repo (no id required; backend injects), stats, confidence, nodes, edges, hotpaths, archaeology, files:FileDetail[], artifacts:Artifact[], warnings:string[]}. Backend stores JSON atomically then exposes reads. Atomic reanalysis keeps old snapshot until new snapshot commit. Fixture export files omit imported Module node; add it only from real IMPORTS target evidence with clear path/name (or omit dangling edge honestly with warning). Do not invent scores or confidences.

M2 publication uses JSON Schema plus `validate_snapshot` semantic checks. A schema-valid but inconsistent graph/report set fails before replacement. The five reports are mandatory; ARCHITECTURE is optional. Full graph Commit counts are separate from the capped recent list. Pure fixture tests and `smoke:m2` need no clone or extraction; real installed-engine validation is selected explicitly with pytest `-m engine`.

Work ownership is now a single agent for the explicitly selected milestone. Previous parallel file assignments are retired. See MILESTONE_STATUS.md for acceptance and deferred fixes.

## M4 architecture map

The canvas loads 300 nodes by default, with explicit 600/900-node views. Stored order is files first, then name; no highest-centrality ranking or entry-point metadata is available. Nodes remain uniformly sized. The graph envelope reports its actual node/edge caps and totals; edge-only truncation never offers a misleading node-load action. Existing 1 MiB response protection returns a safe 413 if unusually long data exceeds the payload budget.

Dagre layout runs in a cancellable module worker, cached by graph geometry in TanStack Query. Local confidence/search filters and selection do not fetch or lay out again. Hiding a node also hides all its incident canvas edges. URL state includes the loaded limit, search, ambiguity filter, selected node and independent detail pages. A node outside the visible subset can still be inspected through its URL, with an explicit notice.

Node details retain the legacy `imports`/`dependents` field names for outgoing/incoming IMPORTS and CALLS. Both lists are paginated independently; their totals are separate from the confidence counts across all stored incident code relationships, including other kinds. Out-of-range pages clamp to the last existing page. Every displayed relationship retains its kind and confidence. The drawer restores its triggering node's focus, or search focus when opened by a direct URL. React Flow owns pan/zoom/positions; GSAP changes only node label highlighting. Extracted dashes stop under reduced motion or above 300 loaded edges.

## M3 presentation and admission

The AnalyzeRequest JSON Schema owns the URL pattern and length policy. Generation emits the browser validator; API admission and worker validation consume the same rule. No URL normalization is silently performed beyond trimming pasted form input before submission.

Status presents three observable wrapper stages, polls at 2 seconds (10 seconds hidden), stops on terminal/permanent errors and explicitly identifies offline/reconnecting state. Long-run notice: `VITE_LONG_RUN_SECONDS`, default 120. Overview presents confidence before stats to keep it visible on laptops, announces expandable coverage limitations, and distinguishes clone depth, saved history and unknown legacy scope. Fixture re-analysis is omitted because a saved example has no public clone target.

## M5 evidence views

`FileDetail.definitions` is an optional additive field containing actual outgoing DEFINES relationships from the stored File node. Queries construct this response without mutating the snapshot. Missing evidence stays unavailable, including legacy snapshots. HotpathDetail now returns full `symbol` identity, independently paginated callers/callees/commits, their totals and clamped page numbers, `pageSize`, `historyAvailable`, `historyUnavailableReason`, `historyTotalCommits` and nullable `recentCommitsTruncated`. Call confidence remains the whole symbol's incoming CALLS mix, independent of drawer pagination.

Hotpath table filters/sorts/pages and selected drawer pages live in the URL. Explorer file lists and Archaeology's already-stored arrays use bounded client rendering pages; the composite read responses still have the existing 1 MiB guard. This is not server pagination of every file/history array. File tree requests remain lazy direct-child projections. No new engine run, parser, private import or database migration occurs in these request paths.

All history views share clone-depth/fixture/unknown scope formatting. Explicit unavailable reasons, partial export coverage and recent-list completeness remain distinct. Commit and ownership metadata has no engine confidence tag; UI explains its provenance instead of inventing EXTRACTED. Co-change edges and symbol definitions retain their actual tags. Unknown File-node representation is not called a verified unsupported language.
