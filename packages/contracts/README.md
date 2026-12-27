# Shared contracts

`schema.json` is the canonical JSON Schema. It defines the stored RepositorySnapshot and endpoint request/response definitions. Run `npm run contracts:generate` at the root to generate `src/generated.ts` and the standalone health schema. Do not hand-edit generated files. `npm run contracts:check` checks for drift in CI.

The API validates stored snapshots against this schema and semantic consistency checks before publication; contract tests validate endpoint responses. TypeScript imports `@trace-harbor/contracts`. Confidence tags remain counts, never a composite score. Unavailable fields use null/availability flags rather than invented values. Fixtures are labeled explicitly and never silently substituted for live results.

M2 adds optional metadata for compatibility with older stored snapshots: history count/coverage/truncation and unavailable reasons, engine defect values, symbol kind/line values, files-touched count, history limit kind, artifact timestamp source and analyzed commit. New projections populate these fields. Missing values in legacy records remain unknown. See `docs/READ_MODEL.md` for legacy field-name semantics, particularly `unsupportedFiles`, `supported` and `generatedAt`.

M6 adds optional `ShimExport` and the `ArtifactBundle` manifest. Older snapshots without shims remain valid and explicitly uncaptured. New exports account for each documented shim path as newly generated, preexisting/omitted or missing. ZIP reports use `docs/codebase/` so generated editor references remain valid. See `docs/READ_MODEL.md` for the archive layout and capture provenance.
