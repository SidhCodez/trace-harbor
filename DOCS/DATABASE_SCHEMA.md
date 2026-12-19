# Database Schema: Trace Harbor

|||
|---|---|
|**Version**|0.2 (planning stage; simplified MVP)|
|**Date**|December 19, 2026|
|**Owner**|Siddiq (solo developer, final-year college project)|
|**Database**|PostgreSQL (Neon free plan or local Postgres in Docker)|
|**Related**|`TRD.md`, `SYSTEM_ARCHITECTURE.md`, `PRD.md`|

> Small schema: **5 tables**. One row in `analyses` is one repository analysis (its status, and the map + history JSONB). No normalized evidence tables, no vectors, no chat, no prompt registry in the MVP.
>
> Plain SQL through the `pg` Node driver. Store all results in PostgreSQL; never store cloned repository files. Generated JSONB payloads follow ColdCase's `@coldcase/core` Zod schemas (history) and the map module's schema (architecture).

---

## 1. Tables at a Glance

| Table | Purpose |
|---|---|
| `users` | GitHub account that signed in |
| `sessions` | Server-side session records; signed cookie holds the session id |
| `analyses` | One analysis per repo: owner, repo info, commit SHA, status, progress step, `architecture` JSONB, `history_snapshot` JSONB, timestamps |
| `ai_calls` | Usage log per job: task, provider, model, tokens, latency, error code |
| `github_cache` | Cached GitHub API responses with ETag and expiry to save rate limit |

Job state lives on the `analyses` row, because the MVP runs **one job at a time** and does not need a separate queue table. See the "Future / deferred" note at the end.

---

## 2. SQL Migration (`db/migrations/001_init.sql`)

```sql
-- Trace Harbor MVP schema (PostgreSQL 14+). Runs on Neon free or local Postgres in Docker.

CREATE TABLE users (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  github_id   BIGINT NOT NULL UNIQUE,
  login       TEXT NOT NULL,
  name        TEXT,
  avatar_url  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id          TEXT PRIMARY KEY,              -- random opaque session id (cookie value is signed)
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_id_idx ON sessions (user_id);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

CREATE TABLE analyses (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  repo_owner       TEXT NOT NULL,
  repo_name        TEXT NOT NULL,
  repo_full_name   TEXT NOT NULL,
  repo_url         TEXT NOT NULL,
  default_branch   TEXT,
  commit_sha       TEXT,

  -- Job state (single in-process runner; one job at a time)
  status           TEXT NOT NULL DEFAULT 'queued'
                   CHECK (status IN ('queued', 'running', 'completed', 'failed')),
  progress_step    TEXT,                     -- e.g. cloning, history, linking, map, claims, verify, saving
  error_code       TEXT,                     -- normalized error code, if failed
  error_message    TEXT,                     -- short user-safe message (no keys/prompts)

  -- Results (JSONB; schema described in TRD section 3.4 / ColdCase @coldcase/core)
  architecture     JSONB,                    -- map module output: files, imports, modules, guide_markdown, warnings
  history_snapshot JSONB,                    -- ColdCase Snapshot
  warnings         JSONB NOT NULL DEFAULT '[]'::jsonb,  -- caps hit, partial results, AI unavailable notes

  started_at       TIMESTAMPTZ,
  finished_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX analyses_user_created_idx ON analyses (user_id, created_at DESC);
CREATE INDEX analyses_status_idx ON analyses (status);

CREATE TABLE ai_calls (
  id             BIGSERIAL PRIMARY KEY,
  analysis_id    UUID REFERENCES analyses(id) ON DELETE CASCADE,
  task           TEXT NOT NULL,              -- claims | era_summary | module_summary | onboarding_guide
  provider       TEXT,                       -- configured endpoint label or host
  model          TEXT NOT NULL,
  prompt_version TEXT,
  input_tokens   INTEGER,
  output_tokens  INTEGER,
  latency_ms     INTEGER,
  error_code     TEXT,                       -- normalized model error code, if any
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ai_calls_analysis_id_idx ON ai_calls (analysis_id);

CREATE TABLE github_cache (
  cache_key   TEXT PRIMARY KEY,              -- hashed method + URL (+ user scope if needed)
  etag        TEXT,
  response    JSONB NOT NULL,
  expires_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX github_cache_expires_at_idx ON github_cache (expires_at);
```

Migration helper for `updated_at` (either set it in application code or add this trigger):

```sql
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER analyses_set_updated_at
BEFORE UPDATE ON analyses
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
```

---

## 3. Data Rules

### 3.1 Ownership and access

- Every query on `analyses` filters by `user_id` from the signed-in session. Other users' rows return 404.
- Deleting an analysis (`DELETE /api/analyses/:id`) removes its row; `ai_calls` rows cascade-delete.
- Deleting a user cascades sessions and analyses.

### 3.2 Jobs

- States: `queued` → `running` → `completed` | `failed`.
- Only one job runs at a time. When a job is queued, the API wakes the in-process runner directly (no polling loop that keeps the Neon compute awake).
- On server start, rows left `queued` or `running` are marked `failed` with `error_code = 'INTERRUPTED'` (or shown as interrupted).
- Caps are configurable environment variables (see `TRD.md` section 3.2); hitting a cap adds to `warnings` and saves partial results.

### 3.3 What is stored vs not stored

Store:
- Map output JSON (`architecture`): file tree, imports/imported_by, entry points, module summaries, onboarding guide, warnings.
- ColdCase snapshot JSON (`history_snapshot`): hotspots, claims, evidence excerpts, confidence, summary, stats.
- AI usage numbers in `ai_calls` (no prompts, no keys).

Never store:
- Cloned repository files, tarballs, or full trees on disk/DB (except the metadata/facts needed above).
- Model API keys or user secrets.
- Prompt text containing secret-like values.

### 3.4 Storage limits (Neon free 1 GB)

- Per-user retention limit (proposed: 10 analyses) with a delete button.
- Delete the temporary clone in a `finally` block after every job.
- Cache GitHub API responses in `github_cache` with expiry and prune expired rows periodically or lazily.
- Sessions expire and can be pruned lazily.

### 3.5 `github_cache` keys

Use a hashed key (`method + URL + identity scope`) so raw tokens never appear in keys. Store the `ETag` returned by GitHub and send `If-None-Match` on repeat requests.

---

## 4. Future / Deferred (not in MVP)

Do not create these tables now. Listed only so the schema can grow later:

- Normalized evidence/claim/file tables (replacing JSONB) if querying individual claims becomes necessary.
- BYOK credentials and job secrets (`provider_credentials`, `job_secrets`) — see deferred `Implentations/BYOK-SPEC.md`.
- A separate `jobs` queue table + checkpointing for pause/resume or multi-worker runners.
- `chunk_embeddings` / pgvector tables for repository Q&A chat.
- Teams, organizations, roles, audit logs.
- Prompt version registry tables (prompts live as files in the repo for the MVP).
