# Draft: versioned structured export and progress events

Status: prepared locally; not submitted to upstream. No upstream source was changed.

## Problem

A hosted wrapper currently must start an isolated stdio MCP server after `forensic extract` to read structured graph data. `forensic query` is Markdown substring search. This is usable with explicit policy permission but requires lifecycle orchestration and many round trips, and some emitted metrics are not present in node properties.

## Proposed public contract

A public CLI command such as `forensic export --repo PATH --format json` with a versioned schema:

- stable graph node identifiers and relationship endpoints, confidence and evidence;
- explicit source-definition and synthetic-symbol counts;
- bounded/paginated output with totals and truncation metadata;
- emitted file PageRank and likely-entry-point confidence, without recalculation by consumers;
- history coverage, window/depth and merge policy;
- scoped author shares and bus factor with an option omitting email identities;
- artifacts with engine version and generated time.

Separately, documented JSON progress events would let hosted UIs display actual extraction phases. Without them the wrapper will show clone/extract/export lifecycle only.

## Evidence

Pinned 0.10.0 fixture: 2 supported files, 3 source definitions, 5 Symbol nodes (two module scopes); 17 persistent relationships despite the CLI file dependency graph's 1 edge. Distinct-callers hotpaths differ semantically from PageRank. File/Symbol query output lacks PageRank and entry-point flags. See ENGINE_CONTRACT.md and saved fixtures.

## Invariants

Retain the five-artifact contract, Endpoint join node, all three confidence tiers, zero-LLM extraction and Apache-2.0 attribution. This is an additive transport proposal, not replacement extraction logic.
