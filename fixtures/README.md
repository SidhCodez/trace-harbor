# Offline engine evidence

Captured 2026-12-27 from repo-clone 0.10.0 using only CLI/MCP public contracts. Engine-name references in the saved Markdown and editor files are normalized to repo-clone. JSON responses have email fields removed; synthetic identity strings are redacted. Do not serve fixture data as real user results.

- `hello-world/artifacts`: real public octocat/Hello-World at `7fd1a60b01f91b314f59955a4e4d4e80d8edf11d`, cloned depth 20; empty supported-source graph, two non-merge commits.
- `tiny/source`: locally authored Python fixture plus one unsupported `.xyz` file; files were under `src/` during extraction. Three commits on Jan 1–3 2026; two display names intentionally share one synthetic identity. See ENGINE_CONTRACT.md for grouping differences.
- `tiny/artifacts`: all five engine contract artifacts plus ARCHITECTURE.
- `tiny/structured`: sanitized `query_tool`, `context_tool`, `archaeology_tool` JSON. Recorded Cypher is embedded in each query response. Raw internal offsets are snapshot-local; they are not a public web ID design.
- `contract`: exact CLI/extract help, MCP tool discovery, and byte-for-byte Markdown reanalysis check.
- `tiny/metadata.json`: observed counts and graph metadata. Binary graph was inspected through public tools, not committed because it stores author identity. No private database adapter is used.

Unit tests use only these saved files, without network, engine invocation, or live clone. This fixture does not cover every supported parser, ambiguous resolution, protocols, repository limits, or changed-input convergence. Crafted UI counts test all confidence states separately.

M6 adds `tiny/shims.json`: ten actual UTF-8 editor files captured through `repo-clone extract <temporary tiny repo> --workers 1` using 0.10.0 on 2026-12-27. The probe uses the same tiny source files in a separately initialized one-commit repo; it does not replace the earlier three-commit report/graph evidence. Shim metadata and the UI explicitly label `fixture_probe`. JSON stores file paths/content as inert fixture data; these are not instructions to run, install or adopt in this workspace. No binary graph, parser downloads or transient cache files are committed.
