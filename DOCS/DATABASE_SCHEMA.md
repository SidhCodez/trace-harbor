# Database Schema: Trace Harbor

| | |
|---|---|
| **Version** | 0.1 (draft, planning stage) |
| **Date** | December 19, 2026 |
| **Owner** | Siddiq (solo developer, final-year project) |
| **Inputs** | `PRD.md`, `TRD.md`, `SYSTEM_ARCHITECTURE.md`, `TECH_STACK.md`, `BYOK_SPEC.md` |
| **Database** | PostgreSQL 15 or newer (Neon Free plan in production, Postgres in Docker locally) |
| **Tested on** | PostgreSQL 16.16 with pgvector 0.6.0 (all SQL in this document was executed, see section 11) |

> **Delivered files.** `001_core.sql` (required), `002_ai_chat_vectors.sql` (optional, needs pgvector), `003_example_data.sql` (fake example rows), `004_query_patterns.sql` (common queries). The SQL is also included in full at the end of this document.

---

## 1. Design Decisions and Adaptations

| # | Decision | Why |
|---|---|---|
| D1 | **34 tables: 30 core + 4 optional**, plus 3 views and 2 maintenance functions | Covers every feature in the PRD; the optional AI chat and vector tables live in a separate migration so the MVP does not depend on pgvector |
| D2 | **The queue is not defined here.** pg-boss creates and owns its own schema | Avoids fighting the library; `jobs` and `job_steps` hold the business truth, pg-boss holds delivery |
| D3 | **`prompt_logs` stores metadata and hashes, not raw prompts or responses** | Privacy and the 1 GB storage cap. An optional `debug_prompt_redacted` column exists, is empty by default, and always has an expiry |
| D4 | **Chat history is opt-in**: stored only if `users.settings.store_chat_history = true`, and expires after 30 days by default | Refines the earlier statement "no question text is stored": the table exists, but the default behaviour stores nothing |
| D5 | **Embeddings column has no fixed dimension**; HNSW indexes are built per dimension as partial expression indexes | Users bring different embedding models, so dimensions differ. Never compare vectors from different models |
| D6 | **"Receipts" and "file records" are views** (`v_receipts`, `v_file_records`), not tables | A receipt is just a verified claim plus its evidence; a view cannot drift out of sync. `SYSTEM_ARCHITECTURE.md` listed `file_records` as a table; treat it as this view |
| D7 | **Rejected claims are kept** (status `rejected` with a reason) but never shown | Needed for the hallucination and verification-pass-rate metrics |
| D8 | **A database trigger enforces "a verified claim must cite evidence"** | The most important rule of the product is protected even if application code has a bug |
| D9 | **Enumerations are `text` + `CHECK`**, not native ENUM types | Easier to change in migrations; works well with Drizzle |
| D10 | **Deleting a user cascades to everything they own** | "Delete my data" is one statement (`DELETE FROM users WHERE id = $1`), tested in section 11 |
| D11 | **One new job state, `interrupted`**, in addition to the PRD list | Needed to mark jobs killed by a free-host restart so they can be resumed. Update `TRD.md` and `BYOK_SPEC.md` to include it |
| D12 | **Private-data safety**: author emails are never stored; only anonymized `author_label` values | Matches the privacy rules in `TRD.md` section 7 |
| D13 | **Ownership is checked through the chain** (`repositories.user_id`), not by repeating `user_id` on every table | Fewer columns; every API query must still join to the owner (see query Q1) and be covered by cross-user tests |

---

## 2. Entity Relationship Diagram

```mermaid
erDiagram
    users ||--o{ sessions : has
    users ||--o| github_tokens : has
    users ||--o{ provider_credentials : owns
    users ||--o{ repositories : owns
    users ||--o{ jobs : starts
    users ||--o{ prompt_logs : generates
    users ||--o{ rate_limit_counters : tracked_by
    users ||--o{ user_lockouts : locked_by
    users ||--o{ chat_sessions : opens

    repositories ||--o{ jobs : analyzed_by
    repositories ||--o{ analyses : has
    provider_credentials ||--o{ jobs : used_by
    jobs ||--o| job_secrets : may_hold
    jobs ||--o{ job_steps : consists_of
    jobs ||--o{ job_events : emits
    jobs ||--o| analyses : produces
    jobs ||--o{ prompt_logs : logs

    prompt_versions ||--o{ prompt_logs : version_of
    prompt_versions ||--o{ onboarding_guides : version_of

    analyses ||--o{ modules : contains
    analyses ||--o{ files : contains
    analyses ||--o| onboarding_guides : has
    analyses ||--o{ hotspots : detects
    analyses ||--o{ evidence_items : collects
    analyses ||--o{ era_summaries : summarizes
    analyses ||--o{ entry_points : has
    analyses ||--o{ chunk_embeddings : indexed_as

    modules ||--o{ files : groups
    files ||--o{ file_dependencies : imports
    files ||--o{ entry_points : is
    files ||--o| hotspots : may_be
    onboarding_guides ||--o{ guide_chunks : streams

    hotspots ||--o| case_files : explained_by
    hotspots ||--o{ hotspot_evidence : ranks
    evidence_items ||--o{ hotspot_evidence : ranked_in
    evidence_items ||--o{ evidence_files : touches
    files ||--o{ evidence_files : touched_by
    case_files ||--o{ claims : contains
    claims ||--o{ claim_evidence : cites
    evidence_items ||--o{ claim_evidence : cited_by

    chat_sessions ||--o{ chat_messages : contains
    chat_messages ||--o{ chat_message_citations : cites
    chunk_embeddings ||--o{ chat_message_citations : cited_as
    files ||--o{ chunk_embeddings : chunked_into
    evidence_items ||--o{ chunk_embeddings : chunked_into
```

### Delete behaviour (summary)
- **Cascade:** user, then everything they own; repository, then its jobs and analyses; analysis, then all of its structure, history, and embeddings.
- **Set null:** `jobs.credential_id` (deleting a key keeps the job record), `analyses.job_id`, `prompt_log_id` references, `files.module_id`.
- Because `jobs.credential_id` is set to null on key deletion, the application must move running jobs to `failed` with `CREDENTIAL_DELETED` (see `BYOK_SPEC.md` 5.4).

---

## 3. Table Catalog

**Legend.** *Required* = `NOT NULL` with no default (the app must supply it) or with a default the app normally relies on. *Optional* = nullable. Types follow section 4. Full column lists with exact types are in the SQL (section 9).

### 3.1 Identity, keys and sessions

| Table | Purpose | Primary key | Foreign keys | Required fields | Optional fields | Notable indexes and constraints |
|---|---|---|---|---|---|---|
| `users` | One row per GitHub user | `id` uuid | none | `github_id`, `github_login`, `role`, `settings`, `created_at`, `updated_at` | `display_name`, `avatar_url`, `last_login_at` | unique `github_id`; `role` in (`user`,`admin`) |
| `sessions` | Login sessions (token hash only) | `id` uuid | `user_id` to `users` (cascade) | `token_hash`, `created_at`, `expires_at` | `last_seen_at`, `revoked_at` | unique `token_hash`; indexes on `user_id`, `expires_at`; `expires_at > created_at` |
| `github_tokens` | Encrypted GitHub OAuth token | `user_id` | `user_id` to `users` (cascade) | `token_ciphertext`, `token_iv`, `token_auth_tag`, `key_version`, `scopes` | none | AES-256-GCM, AAD = user id |
| `provider_credentials` | User's model keys (BYOK) | `id` uuid | `user_id` to `users` (cascade) | `provider`, `label`, `model`, `key_version` | `base_url`, `key_ciphertext`, `key_iv`, `key_auth_tag`, `key_last4`, `last_validated_at` | unique (`user_id`,`label`); cipher fields all-or-none; key required unless `ollama`; base URL required for `openai_compatible` and `ollama` |

### 3.2 Repositories and prompt registry

| Table | Purpose | Primary key | Foreign keys | Required fields | Optional fields | Notable indexes and constraints |
|---|---|---|---|---|---|---|
| `repositories` | Repositories a user added | `id` uuid | `user_id` to `users` (cascade) | `host`, `owner`, `name`, `url`, `visibility` | `default_branch`, `size_kb`, `primary_language`, `last_analyzed_at` | unique (`user_id`,`host`,`owner`,`name`); index (`user_id`,`created_at` desc); host limited to `github.com` |
| `prompt_versions` | Registry pinning which prompt text was used | (`prompt_id`, `version`) | none | `task`, `content_sha256` | `schema_sha256`, `default_temperature`, `max_output_tokens`, `input_token_budget`, `notes` | synced from `/packages/prompts` at app start |

### 3.3 Jobs and AI usage

| Table | Purpose | Primary key | Foreign keys | Required fields | Optional fields | Notable indexes and constraints |
|---|---|---|---|---|---|---|
| `jobs` | One analysis run | `id` uuid | `user_id` (cascade), `repository_id` (cascade), `credential_id` (set null) | `state`, `uses_session_secret`, `progress`, `options`, `created_at` | `idempotency_key`, `queue_job_id`, `resume_after`, `last_error_code`, `estimate`, `heartbeat_at`, `started_at`, `finished_at` | unique (`user_id`,`idempotency_key`) when set; **unique (`user_id`) where state is queued or running** (one active job per user); partial index on open states |
| `job_secrets` | Session-only encrypted keys | `job_id` | `job_id` to `jobs` (cascade) | `ciphertext`, `iv`, `auth_tag`, `key_version`, `expires_at` | none | index on `expires_at`; deleted by cleanup |
| `job_steps` | Checkpoints per step (resume support) | `id` uuid | `job_id` to `jobs` (cascade) | `step_key`, `seq`, `state`, `attempts` | `error_code`, `output_ref`, `started_at`, `finished_at` | unique (`job_id`,`step_key`); index (`job_id`,`seq`) |
| `job_events` | Event log for SSE replay | `id` bigint identity | `job_id` to `jobs` (cascade) | `type`, `payload`, `created_at` | none | index (`job_id`,`id`); the id is the `Last-Event-ID` |
| `prompt_logs` | One row per model call (usage, errors, versions) | `id` uuid | `user_id` (cascade), `job_id` (cascade), `step_id` (set null), `retry_of` (self, set null), (`prompt_id`,`prompt_version`) to `prompt_versions` | `task`, `provider`, `model`, `attempt`, `status`, `redaction_count` | `error_code`, `input_tokens`, `output_tokens`, `latency_ms`, `temperature`, `prompt_sha256`, `response_sha256`, `evidence_item_count`, `debug_prompt_redacted`, `debug_expires_at`, `prompt_id`/`prompt_version` (both or neither) | error rows need an `error_code`; debug text needs an expiry; indexes on job, user, prompt version, errors, debug expiry |

### 3.4 Analyses and structure (Architecture module)

| Table | Purpose | Primary key | Foreign keys | Required fields | Optional fields | Notable indexes and constraints |
|---|---|---|---|---|---|---|
| `analyses` | One run over one commit | `id` uuid | `repository_id` (cascade), `job_id` (set null, unique) | `commit_hash`, `module_versions`, `status`, `ai_free`, `files_analyzed`, `files_ignored`, `caps_applied` | `branch`, `history_commit_limit`, `history_from`, `history_to`, `completed_at` | commit hash must be 40 or 64 hex chars; indexes (`repository_id`,`created_at` desc) and (`repository_id`,`commit_hash`) |
| `modules` | Logical modules | `id` uuid | `analysis_id` (cascade), `prompt_log_id` (set null) | `name`, `summary_status` | `path_prefix`, `summary_text` | unique (`analysis_id`,`name`) |
| `files` | Files seen (including ignored ones, for transparency) | `id` uuid | `analysis_id` (cascade), `module_id` (set null) | `path`, `is_entry_point`, `is_ignored` | `language`, `size_bytes`, `line_count`, `ignore_reason`, `content_sha256` | unique (`analysis_id`,`path`); `ignore_reason` only when ignored; partial index on non-ignored files |
| `file_dependencies` | Dependency edges | `id` bigint identity | `analysis_id`, `from_file_id`, `to_file_id` (all cascade) | `kind`, `from_file_id`, and **exactly one** of `to_file_id` or `to_external` | one of the two targets | partial unique indexes for internal and external edges; index on `to_file_id` (dependents) |
| `entry_points` | Detected entry points | `id` uuid | `analysis_id`, `file_id` (cascade) | `kind` | `detail` | unique (`file_id`,`kind`) |
| `onboarding_guides` | The written onboarding guide | `id` uuid | `analysis_id` (cascade, unique), `prompt_log_id` (set null), (`prompt_id`,`prompt_version`) to `prompt_versions` | `status` | `content_md` (required when complete), `provider`, `model`, `prompt_id`/`prompt_version`, `completed_at` | one guide per analysis |
| `guide_chunks` | Partial guide text while streaming | (`guide_id`,`seq`) | `guide_id` (cascade) | `text` | none | delete when guide completes |

### 3.5 History (Evidence module)

| Table | Purpose | Primary key | Foreign keys | Required fields | Optional fields | Notable indexes and constraints |
|---|---|---|---|---|---|---|
| `hotspots` | Ranked important or often-changed files | `id` uuid | `analysis_id`, `file_id` (cascade) | `rank`, `score`, `commit_count`, `recent_commit_count`, `author_count`, `status` | none | unique (`analysis_id`,`file_id`) and (`analysis_id`,`rank`) |
| `evidence_items` | Everything a claim may cite | `id` uuid | `analysis_id` (cascade) | `evidence_key`, `kind`, `metadata` | `source_url`, `title`, `body_excerpt`, `author_label`, `occurred_at`, `content_sha256` | unique (`analysis_id`,`evidence_key`); key format `c-…`, `pr-…`, `iss-…`, `bl-…`, `doc-…` |
| `evidence_files` | Which files an evidence item touches | (`evidence_id`,`file_id`) | both cascade | `change_type` | none | index on `file_id` |
| `hotspot_evidence` | Ranked evidence per hotspot (audit trail) | (`hotspot_id`,`evidence_id`) | both cascade | `relevance_rank`, `included_in_prompt` | `relevance_score` | index on `evidence_id` |
| `case_files` | The explanation page for a hotspot | `id` uuid | `hotspot_id` (cascade, unique), `prompt_log_id` (set null) | `status` | `title`, `summary` | one case file per hotspot |
| `claims` | Drafted statements (verified or rejected) | `id` uuid | `case_file_id` (cascade), `prompt_log_id` (set null) | `claim_text`, `claim_type`, `status`, `verifier_rules` | `rejection_reason` (required if rejected) | **deferred trigger: verified claim must have at least one evidence row**; index (`case_file_id`,`status`) |
| `claim_evidence` | Evidence cited by a claim | (`claim_id`,`evidence_id`) | both cascade | none beyond keys | `quote_excerpt` | index on `evidence_id` |
| `era_summaries` | Period summaries of repository history | `id` uuid | `analysis_id` (cascade), `prompt_log_id` (set null) | `period_start`, `period_end`, `summary_text` | none | `period_end >= period_start` |

### 3.6 Caches and limits

| Table | Purpose | Primary key | Foreign keys | Required fields | Optional fields | Notable indexes and constraints |
|---|---|---|---|---|---|---|
| `github_cache` | GitHub responses for conditional requests | `cache_key` | `user_id` (cascade, optional) | `response`, `fetched_at`, `expires_at` | `etag`, `user_id` (null means shareable public data) | index on `expires_at` |
| `result_cache` | Reusable computed results | `cache_key` | `repository_id` (cascade, optional) | `kind`, `value`, `expires_at` | `repository_id` | indexes on `expires_at`, `repository_id` |
| `rate_limit_counters` | Persistent per-user counters | (`user_id`,`kind`,`window_start`) | `user_id` (cascade) | `count` | none | cleaned after 2 days |
| `user_lockouts` | Temporary lockouts (for example failed key validations) | (`user_id`,`kind`) | `user_id` (cascade) | `locked_until` | none | cleaned when expired |

### 3.7 Optional AI chat and vectors (`002_ai_chat_vectors.sql`)

| Table | Purpose | Primary key | Foreign keys | Required fields | Optional fields | Notable indexes and constraints |
|---|---|---|---|---|---|---|
| `chunk_embeddings` (**Embeddings**) | Vectorized code and evidence chunks | `id` uuid | `analysis_id` (cascade), `file_id` (cascade), `evidence_id` (cascade), `prompt_log_id` (set null) | `kind`, `text_content`, `text_sha256`, `embedding_model`, `dimension`, `embedding` | `file_id`/`evidence_id` (one required by kind), `start_line`, `end_line`, `token_estimate`, `prompt_log_id` | `vector_dims(embedding) = dimension`; **HNSW partial expression index** (768 dims, cosine); lookup index (`analysis_id`,`embedding_model`); unique chunk per file or evidence item and model |
| `chat_sessions` (**ChatHistory**) | A Q&A conversation | `id` uuid | `user_id`, `repository_id`, `analysis_id` (all cascade) | `retention_expires_at` (default 30 days) | `title`, `last_message_at` | indexes on user and expiry |
| `chat_messages` (**ChatHistory**) | Messages in a conversation | `id` uuid | `session_id` (cascade), `prompt_log_id` (set null) | `seq`, `role`, `content`, `status` | `prompt_log_id` | unique (`session_id`,`seq`) |
| `chat_message_citations` | Chunks cited by an answer | (`message_id`,`chunk_id`) | both cascade | `rank` | none | index on `chunk_id` |

> **Name mapping for your template.** *ChatHistory* is `chat_sessions` + `chat_messages`. *PromptLogs* is `prompt_logs` (plus `prompt_versions` for the registry). *Embeddings* is `chunk_embeddings`.

### 3.8 Views and functions

| Object | Purpose |
|---|---|
| `v_receipts` | Verified claims joined with their evidence (JSON array); this is what the Case File page shows |
| `v_file_records` | One row per file with module, dependency counts, hotspot score, and case status; this is the **File View** join |
| `v_job_usage` | Calls, failed calls, tokens, and average latency per job |
| `cleanup_expired()` | Deletes expired secrets, sessions, caches, rate-limit rows, lockouts; clears expired debug prompts. Run every 15 minutes |
| `cleanup_expired_chat()` | Deletes expired chat sessions (optional migration) |
| `set_updated_at()`, `check_verified_claim_has_evidence()` | Trigger functions |

---

## 4. Data Type Conventions

| Use | Type | Reason |
|---|---|---|
| Primary keys | `uuid` with `gen_random_uuid()` | No guessable ids in URLs; built in since PostgreSQL 13 |
| High-volume append tables | `bigint GENERATED ALWAYS AS IDENTITY` (`job_events`, `file_dependencies`) | Smaller and ordered; the event id doubles as `Last-Event-ID` |
| Time | `timestamptz` (UTC) | Avoids time zone bugs |
| Free text, names, URLs, enums | `text` (+ `CHECK` for enums) | No arbitrary length limits |
| Flexible structured data | `jsonb` (progress, options, estimates, metadata, cached values) | Use only for data that is not queried relationally |
| Secrets (encrypted) | `bytea` for ciphertext, IV, and auth tag | Binary AES-GCM output; never plain text |
| Scores | `numeric(10,4)` | Exact decimal values |
| Counters and token counts | `integer` with `CHECK (>= 0)` | Prevent negative values |
| Hashes | `text` (hex) | Simple and debuggable |
| Embeddings | `vector` (pgvector), dimension recorded in a separate column | Different embedding models, different sizes |
| Lists | `text[]` only for small lists (`scopes`, `verifier_rules`) | Avoids extra tables for tiny lists |

---

## 5. Relationships Summary

| Relationship | Cardinality | Notes |
|---|---|---|
| user to repositories | 1 to many | unique per owner/name |
| user to credentials | 1 to many (max 5, app-enforced) | deleting a credential keeps job history |
| repository to jobs | 1 to many | |
| repository to analyses | 1 to many | one per run; several per commit are allowed (different model or prompt version) |
| job to analysis | 1 to 0 or 1 | `analyses.job_id` unique |
| analysis to modules, files, hotspots, evidence | 1 to many | |
| module to files | 1 to many | file may have no module |
| file to dependencies | many to many (through `file_dependencies`) | internal files or external package names |
| hotspot to case file | 1 to 0 or 1 | |
| case file to claims | 1 to many | |
| claim to evidence | many to many (`claim_evidence`) | verified claims need at least one |
| hotspot to evidence | many to many (`hotspot_evidence`) | ranking audit |
| evidence to files | many to many (`evidence_files`) | which files an item touches |
| prompt version to prompt logs | 1 to many | pins exact prompt used |
| chat session to messages | 1 to many | optional feature |
| message to cited chunks | many to many | optional feature |

---

## 6. Rules the Database Enforces (and tests that prove it)

Each rule below was executed against PostgreSQL 16 with pgvector; see section 11.

| # | Rule | Enforced by |
|---|---|---|
| 1 | A verified claim with no evidence is rejected at commit | deferred constraint trigger |
| 2 | A rejected claim must have a rejection reason | `CHECK` |
| 3 | A user can have only one queued or running job | partial unique index |
| 4 | The same idempotency key cannot create two jobs | partial unique index |
| 5 | A commit hash must be valid hex (40 or 64 chars) | `CHECK` with regex |
| 6 | A dependency has exactly one target (internal file or external package) | `CHECK` |
| 7 | Providers other than `ollama` must have an encrypted key; cipher, IV, and tag are all present or all absent | `CHECK` |
| 8 | Evidence keys must look like `c-…`, `pr-…`, `iss-…`, `bl-…`, `doc-…` | `CHECK` with regex |
| 9 | A prompt log can only reference a prompt version that exists | composite foreign key |
| 10 | Embedding dimension must match the stored vector | `CHECK` with `vector_dims` |
| 11 | Deleting a user removes all of their data | cascading foreign keys |
| 12 | Expired secrets, sessions, caches, and debug prompts are removed | `cleanup_expired()` |

---

## 7. Index Strategy

**Principles:** index every foreign key you filter or join by; use **partial indexes** for hot subsets; keep indexes few because free-tier storage is capped at 1 GB.

| Access pattern | Index |
|---|---|
| Dashboard lists for a user | `repositories (user_id, created_at desc)`, `jobs (user_id, created_at desc)` |
| Find work to resume or recover | partial `jobs (state) where state in (queued, running, paused_rate_limited, interrupted)` |
| Prevent duplicates and double jobs | partial unique indexes on `jobs` |
| SSE replay after reconnect | `job_events (job_id, id)` |
| File View and dependency lookups | `files (analysis_id, path)` (unique), `file_dependencies (to_file_id)`, `file_dependencies (analysis_id)` |
| Case file and receipts | `claims (case_file_id, status)`, `claim_evidence (evidence_id)`, `evidence_items (analysis_id, evidence_key)` (unique) |
| Cost and error reports | `prompt_logs (user_id, created_at desc)`, `(prompt_id, prompt_version)`, partial on errors |
| Cleanup jobs | indexes on every `expires_at` or retention column |
| Vector search (optional) | HNSW partial expression index (below) plus `(analysis_id, embedding_model)` |

### 7.1 Vector index details (optional feature)

| Question | Answer |
|---|---|
| Which index? | **HNSW** with cosine distance: no training step, good recall, works well at this size. **IVFFlat** is provided as a commented alternative; build it only after data exists and set `lists` to roughly the square root of the row count |
| Why a partial expression index? | The column has no fixed dimension (different embedding models). `embedding::vector(768)` with `WHERE dimension = 768` gives a fixed-size index per dimension. Add one index per dimension you actually use |
| How do queries hit it? | They must use the **same expression and predicate**: `ORDER BY embedding::vector(768) <=> $1::vector(768)` and `WHERE dimension = 768`. Confirmed with `EXPLAIN` in testing |
| Filters | Always also filter by `analysis_id` and `embedding_model`. HNSW applies such filters after the index scan, so with very selective filters you may get fewer than `k` results; newer pgvector versions offer iterative scans for this (*verify the version your host provides*) |
| Limits | pgvector indexes support up to about 2,000 dimensions for the `vector` type (*verify for your version*); the table check enforces the same bound |
| Different models | Never compare vectors from different `embedding_model` values. Changing model means re-indexing the analysis |
| Availability | Tested with pgvector 0.6.0. **Check that your Neon plan offers the extension** before planning this feature. If not, skip `002_ai_chat_vectors.sql` entirely |

### 7.2 Size awareness (assumptions, not measurements)
A 768-dimension vector is about 3 KB of raw floats, so 1,000 chunks is roughly 3 MB plus the index and the stored chunk text. A small-repository analysis without vectors is likely well under a few MB (files, edges, evidence excerpts, claims, usage rows). Measure real sizes with query Q10 after your first test run, then set per-user analysis limits so the 1 GB free cap is never reached.

---

## 8. Example Records

Full runnable example rows are in section 10 (`003_example_data.sql`). They describe one fake repository, `acme/orders-api`, with a hotspot file whose retry logic is explained by one verified claim and one rejected claim.

### 8.1 What a few rows look like

**`users`**

| id | github_id | github_login | role | settings |
|---|---|---|---|---|
| `…0001` | 4242001 | demo-dev | user | `{"store_chat_history": true}` |

**`provider_credentials`** (binary fields are fake)

| id | provider | label | model | key_ciphertext | key_last4 |
|---|---|---|---|---|---|
| `…0020` | gemini | My free Gemini key | example-model-name | `\x9f3a1c…` (encrypted bytes) | x9Qz |

**`jobs`**

| id | state | idempotency_key | estimate |
|---|---|---|---|
| `…0030` | completed | web-7f3c2a10 | `{"calls": 24, "input_tokens": 96000, "output_tokens": 18600}` |

**`evidence_items`**

| evidence_key | kind | title | author_label | source_url |
|---|---|---|---|---|
| c-1a2b3c4 | commit | Add retry with backoff to DB connect | author-2 | …/commit/1a2b3c4 |
| iss-17 | issue | Duplicate orders after DB timeout | author-1 | …/issues/17 |
| pr-42 | pull_request | Fix duplicate orders (closes #17) | author-2 | …/pull/42 |

**`claims`**

| claim_text | status | rejection_reason | verifier_rules |
|---|---|---|---|
| The retry logic was added to stop duplicate orders caused by database timeouts. | verified | null | `{evidence_exists, touches_file, key_facts_present}` |
| The jitter was added to satisfy a PCI audit. | rejected | cited evidence does not mention an audit | `{key_facts_present}` |

**`prompt_logs`** (metadata only: note there is no prompt text)

| task | provider | model | prompt | status | error_code | input / output tokens | latency |
|---|---|---|---|---|---|---|---|
| claim_draft | gemini | example-model-name | claim_draft v1 | error | RATE_LIMITED | null / null | 350 ms |
| claim_draft | gemini | example-model-name | claim_draft v1 (attempt 2, retry of the row above) | ok | null | 3,850 / 410 | 5,900 ms |

### 8.2 What the File View endpoint returns for `src/db/retry.ts` (built from `v_file_records` and `v_receipts`)

```json
{
  "path": "src/db/retry.ts",
  "language": "TypeScript",
  "structure": {
    "module": null,
    "isEntryPoint": false,
    "importsCount": 0,
    "importedByCount": 1,
    "importedBy": ["src/api/routes.ts"]
  },
  "history": {
    "hotspotScore": 8.75,
    "caseFileId": "00000000-0000-4000-8000-0000000000a0",
    "caseStatus": "verified",
    "receipts": [
      {
        "claim": "The retry logic was added to stop duplicate orders caused by database timeouts.",
        "type": "cause",
        "evidence": [
          { "key": "iss-17",    "kind": "issue",  "title": "Duplicate orders after DB timeout",     "url": "https://github.com/acme/orders-api/issues/17" },
          { "key": "c-1a2b3c4", "kind": "commit", "title": "Add retry with backoff to DB connect", "url": "https://github.com/acme/orders-api/commit/1a2b3c4" }
        ]
      }
    ]
  }
}
```

Note that the rejected claim never appears here.

---

## 9. Complete SQL Schema

Apply in order with `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <file>`. Each file runs in one transaction.

### 9.1 `001_core.sql` (required)

```sql
-- ============================================================================
-- Trace Harbor - 001_core.sql
-- Core schema (PostgreSQL 15+; tested for Neon-compatible features only).
-- No extensions required. gen_random_uuid() is built in since PostgreSQL 13.
-- Conventions:
--   * Primary keys: uuid (gen_random_uuid()), except high-volume append tables (bigint identity)
--   * Time: timestamptz, always UTC in the app
--   * Enumerations: text + CHECK (easier to migrate than native ENUM types)
--   * Child rows of a user's data cascade on delete, so "delete my data" is one DELETE on users
--   * The queue (pg-boss) creates and owns its own schema; it is NOT defined here
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- Helper: keep updated_at current
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- 1. IDENTITY AND SESSIONS
-- ============================================================================

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  github_id     bigint NOT NULL UNIQUE,
  github_login  text   NOT NULL,
  display_name  text,
  avatar_url    text,
  role          text   NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  settings      jsonb  NOT NULL DEFAULT '{}'::jsonb,   -- e.g. {"store_chat_history": false}
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);
CREATE TRIGGER trg_users_updated BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,                    -- hash of the session token, never the token
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  last_seen_at timestamptz,
  revoked_at   timestamptz,
  CHECK (expires_at > created_at)
);
CREATE INDEX idx_sessions_user    ON sessions (user_id);
CREATE INDEX idx_sessions_expires ON sessions (expires_at);

-- GitHub OAuth access token (used for authenticated API calls and higher rate limits).
-- Encrypted exactly like model keys (AES-256-GCM, AAD = user_id).
CREATE TABLE github_tokens (
  user_id          uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  token_ciphertext bytea NOT NULL,
  token_iv         bytea NOT NULL,
  token_auth_tag   bytea NOT NULL,
  key_version      integer NOT NULL DEFAULT 1,
  scopes           text[]  NOT NULL DEFAULT '{}',
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_github_tokens_updated BEFORE UPDATE ON github_tokens
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================================
-- 2. BRING-YOUR-OWN-KEY (see BYOK_SPEC.md)
-- ============================================================================

CREATE TABLE provider_credentials (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider          text NOT NULL
                    CHECK (provider IN ('gemini', 'groq', 'openrouter', 'openai_compatible', 'ollama')),
  label             text NOT NULL,
  base_url          text,                               -- required for openai_compatible and ollama
  model             text NOT NULL,
  key_ciphertext    bytea,                              -- NULL only for keyless ollama
  key_iv            bytea,
  key_auth_tag      bytea,
  key_version       integer NOT NULL DEFAULT 1,
  key_last4         text CHECK (key_last4 IS NULL OR char_length(key_last4) <= 4),
  last_validated_at timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, label),
  -- ciphertext, iv and tag are all present or all absent
  CHECK ((key_ciphertext IS NULL AND key_iv IS NULL AND key_auth_tag IS NULL)
      OR (key_ciphertext IS NOT NULL AND key_iv IS NOT NULL AND key_auth_tag IS NOT NULL)),
  -- every provider except ollama must have a key
  CHECK (provider = 'ollama' OR key_ciphertext IS NOT NULL),
  -- custom endpoints need a base URL
  CHECK (provider NOT IN ('openai_compatible', 'ollama') OR base_url IS NOT NULL)
);
CREATE INDEX idx_credentials_user ON provider_credentials (user_id);
CREATE TRIGGER trg_credentials_updated BEFORE UPDATE ON provider_credentials
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
-- Max 5 credentials per user is enforced in the application (BYOK_SPEC.md 6.5).

-- ============================================================================
-- 3. REPOSITORIES
-- ============================================================================

CREATE TABLE repositories (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  host             text NOT NULL DEFAULT 'github.com' CHECK (host IN ('github.com')),
  owner            text NOT NULL,
  name             text NOT NULL,
  url              text NOT NULL,
  default_branch   text,
  visibility       text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'private')),
  size_kb          integer CHECK (size_kb IS NULL OR size_kb >= 0),
  primary_language text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  last_analyzed_at timestamptz,
  UNIQUE (user_id, host, owner, name)
);
CREATE INDEX idx_repositories_user ON repositories (user_id, created_at DESC);
CREATE TRIGGER trg_repositories_updated BEFORE UPDATE ON repositories
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================================
-- 4. PROMPT REGISTRY (prompts live in the repository; this pins what was used)
-- ============================================================================

CREATE TABLE prompt_versions (
  prompt_id            text    NOT NULL,                -- e.g. 'claim_draft'
  version              integer NOT NULL CHECK (version >= 1),
  task                 text    NOT NULL,
  content_sha256       text    NOT NULL,                -- hash of the prompt file
  schema_sha256        text,                            -- hash of the output schema file
  default_temperature  numeric(3,2) CHECK (default_temperature IS NULL OR default_temperature BETWEEN 0 AND 2),
  max_output_tokens    integer CHECK (max_output_tokens IS NULL OR max_output_tokens > 0),
  input_token_budget   integer CHECK (input_token_budget IS NULL OR input_token_budget > 0),
  notes                text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (prompt_id, version)
);
-- Synced from /packages/prompts at application start (upsert by prompt_id + version).

-- ============================================================================
-- 5. JOBS (the pg-boss queue holds the delivery; these tables hold the truth)
-- ============================================================================

CREATE TABLE jobs (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  repository_id       uuid NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  credential_id       uuid REFERENCES provider_credentials(id) ON DELETE SET NULL,
  uses_session_secret boolean NOT NULL DEFAULT false,
  idempotency_key     text,
  queue_job_id        uuid,                              -- id inside pg-boss (informational)
  state               text NOT NULL DEFAULT 'queued'
                      CHECK (state IN ('queued', 'running', 'paused_rate_limited',
                                       'interrupted', 'failed', 'completed', 'cancelled')),
  resume_after        timestamptz,
  last_error_code     text,
  progress            jsonb NOT NULL DEFAULT '{}'::jsonb,
  options             jsonb NOT NULL DEFAULT '{}'::jsonb, -- caps used for this run
  estimate            jsonb,                              -- usage estimate shown before the run
  heartbeat_at        timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  started_at          timestamptz,
  finished_at         timestamptz,
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_jobs_user_created ON jobs (user_id, created_at DESC);
CREATE INDEX idx_jobs_repo         ON jobs (repository_id);
CREATE INDEX idx_jobs_open_states  ON jobs (state)
  WHERE state IN ('queued', 'running', 'paused_rate_limited', 'interrupted');
-- Same request sent twice creates one job.
CREATE UNIQUE INDEX uq_jobs_idempotency ON jobs (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
-- One queued-or-running job per user (free-tier protection).
CREATE UNIQUE INDEX uq_jobs_one_active_per_user ON jobs (user_id)
  WHERE state IN ('queued', 'running');
CREATE TRIGGER trg_jobs_updated BEFORE UPDATE ON jobs
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Session-only keys (BYOK_SPEC.md 5.3). Deleted when the job ends or expires.
CREATE TABLE job_secrets (
  job_id      uuid PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
  ciphertext  bytea NOT NULL,
  iv          bytea NOT NULL,
  auth_tag    bytea NOT NULL,
  key_version integer NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  CHECK (expires_at > created_at)
);
CREATE INDEX idx_job_secrets_expires ON job_secrets (expires_at);

CREATE TABLE job_steps (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id      uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  step_key    text NOT NULL,                             -- e.g. 'clone', 'facts', 'claims:<hotspot_id>'
  seq         integer NOT NULL,
  state       text NOT NULL DEFAULT 'pending'
              CHECK (state IN ('pending', 'running', 'completed', 'failed', 'skipped')),
  attempts    integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  error_code  text,
  output_ref  jsonb,
  started_at  timestamptz,
  finished_at timestamptz,
  UNIQUE (job_id, step_key)
);
CREATE INDEX idx_job_steps_job_seq ON job_steps (job_id, seq);

-- Event log for the SSE stream. The identity id is the Last-Event-ID.
CREATE TABLE job_events (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id     uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  type       text NOT NULL
             CHECK (type IN ('step_started', 'step_progress', 'step_completed', 'usage_update',
                             'paused', 'interrupted', 'failed', 'completed', 'cancelled', 'guide_delta')),
  payload    jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_job_events_job_id ON job_events (job_id, id);

-- ============================================================================
-- 6. ANALYSES (one run of the two modules over one commit)
-- ============================================================================

CREATE TABLE analyses (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  repository_id   uuid NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  job_id          uuid UNIQUE REFERENCES jobs(id) ON DELETE SET NULL,
  commit_hash     text NOT NULL CHECK (commit_hash ~ '^[0-9a-f]{40}([0-9a-f]{24})?$'),
  branch          text,
  history_commit_limit integer CHECK (history_commit_limit IS NULL OR history_commit_limit > 0),
  history_from    timestamptz,
  history_to      timestamptz,
  module_versions jsonb NOT NULL DEFAULT '{}'::jsonb,    -- versions of the two analysis modules
  status          text NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'partial', 'complete', 'failed')),
  ai_free         boolean NOT NULL DEFAULT false,        -- finished in AI-free mode
  files_analyzed  integer NOT NULL DEFAULT 0 CHECK (files_analyzed >= 0),
  files_ignored   integer NOT NULL DEFAULT 0 CHECK (files_ignored >= 0),
  caps_applied    jsonb NOT NULL DEFAULT '{}'::jsonb,    -- which caps limited the result
  created_at      timestamptz NOT NULL DEFAULT now(),
  completed_at    timestamptz
);
CREATE INDEX idx_analyses_repo        ON analyses (repository_id, created_at DESC);
CREATE INDEX idx_analyses_repo_commit ON analyses (repository_id, commit_hash);

-- ============================================================================
-- 7. AI USAGE / PROMPT LOGS
--    Metadata and hashes only. Raw prompts and responses are NOT stored by default.
--    debug_prompt_redacted is filled only if debug logging is explicitly switched on,
--    and always expires (see cleanup_expired()).
-- ============================================================================

CREATE TABLE prompt_logs (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_id              uuid REFERENCES jobs(id) ON DELETE CASCADE,       -- NULL for chat or validation calls
  step_id             uuid REFERENCES job_steps(id) ON DELETE SET NULL,
  task                text NOT NULL
                      CHECK (task IN ('module_summary', 'onboarding_guide', 'claim_draft', 'era_summary',
                                      'ask_repo', 'embedding', 'credential_validation')),
  provider            text NOT NULL,
  model               text NOT NULL,
  prompt_id           text,
  prompt_version      integer,
  attempt             integer NOT NULL DEFAULT 1 CHECK (attempt >= 1),
  retry_of            uuid REFERENCES prompt_logs(id) ON DELETE SET NULL,
  status              text NOT NULL CHECK (status IN ('ok', 'error')),
  error_code          text CHECK (error_code IS NULL OR error_code IN
                        ('INVALID_KEY', 'RATE_LIMITED', 'QUOTA_EXHAUSTED', 'MODEL_NOT_FOUND',
                         'CONTEXT_TOO_LONG', 'PROVIDER_UNAVAILABLE', 'BAD_OUTPUT')),
  input_tokens        integer CHECK (input_tokens IS NULL OR input_tokens >= 0),
  output_tokens       integer CHECK (output_tokens IS NULL OR output_tokens >= 0),
  latency_ms          integer CHECK (latency_ms IS NULL OR latency_ms >= 0),
  temperature         numeric(3,2),
  prompt_sha256       text,
  response_sha256     text,
  redaction_count     integer NOT NULL DEFAULT 0 CHECK (redaction_count >= 0),
  evidence_item_count integer CHECK (evidence_item_count IS NULL OR evidence_item_count >= 0),
  debug_prompt_redacted text,
  debug_expires_at    timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (prompt_id, prompt_version) REFERENCES prompt_versions (prompt_id, version),
  CHECK ((prompt_id IS NULL) = (prompt_version IS NULL)),
  CHECK (status = 'ok' OR error_code IS NOT NULL OR task = 'credential_validation'),
  CHECK (debug_prompt_redacted IS NULL OR debug_expires_at IS NOT NULL)
);
CREATE INDEX idx_prompt_logs_job      ON prompt_logs (job_id);
CREATE INDEX idx_prompt_logs_user     ON prompt_logs (user_id, created_at DESC);
CREATE INDEX idx_prompt_logs_prompt   ON prompt_logs (prompt_id, prompt_version);
CREATE INDEX idx_prompt_logs_errors   ON prompt_logs (error_code) WHERE status = 'error';
CREATE INDEX idx_prompt_logs_debug_ttl ON prompt_logs (debug_expires_at)
  WHERE debug_prompt_redacted IS NOT NULL;

-- ============================================================================
-- 8. STRUCTURE (Architecture module output)
-- ============================================================================

CREATE TABLE modules (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  analysis_id     uuid NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
  name            text NOT NULL,
  path_prefix     text,
  summary_text    text,                                   -- AI-written, optional
  summary_status  text NOT NULL DEFAULT 'not_generated'
                  CHECK (summary_status IN ('not_generated', 'generated', 'failed')),
  prompt_log_id   uuid REFERENCES prompt_logs(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (analysis_id, name)
);

CREATE TABLE files (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  analysis_id     uuid NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
  path            text NOT NULL,
  language        text,
  size_bytes      integer CHECK (size_bytes IS NULL OR size_bytes >= 0),
  line_count      integer CHECK (line_count IS NULL OR line_count >= 0),
  module_id       uuid REFERENCES modules(id) ON DELETE SET NULL,
  is_entry_point  boolean NOT NULL DEFAULT false,
  is_ignored      boolean NOT NULL DEFAULT false,
  ignore_reason   text,
  content_sha256  text,
  UNIQUE (analysis_id, path),
  CHECK (is_ignored OR ignore_reason IS NULL)
);
CREATE INDEX idx_files_module ON files (module_id);
CREATE INDEX idx_files_analysis_active ON files (analysis_id) WHERE NOT is_ignored;

CREATE TABLE file_dependencies (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  analysis_id   uuid NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
  from_file_id  uuid NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  to_file_id    uuid REFERENCES files(id) ON DELETE CASCADE,   -- internal dependency
  to_external   text,                                          -- external package name
  kind          text NOT NULL DEFAULT 'import' CHECK (kind IN ('import', 'require', 'include', 'other')),
  CHECK ((to_file_id IS NOT NULL) <> (to_external IS NOT NULL))  -- exactly one target
);
CREATE UNIQUE INDEX uq_file_dep_internal ON file_dependencies (from_file_id, to_file_id, kind)
  WHERE to_file_id IS NOT NULL;
CREATE UNIQUE INDEX uq_file_dep_external ON file_dependencies (from_file_id, to_external, kind)
  WHERE to_external IS NOT NULL;
CREATE INDEX idx_file_dep_to       ON file_dependencies (to_file_id) WHERE to_file_id IS NOT NULL;
CREATE INDEX idx_file_dep_analysis ON file_dependencies (analysis_id);

CREATE TABLE entry_points (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  analysis_id uuid NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
  file_id     uuid NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('main', 'server', 'cli', 'script', 'test', 'other')),
  detail      text,
  UNIQUE (file_id, kind)
);
CREATE INDEX idx_entry_points_analysis ON entry_points (analysis_id);

CREATE TABLE onboarding_guides (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  analysis_id   uuid NOT NULL UNIQUE REFERENCES analyses(id) ON DELETE CASCADE,
  status        text NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'streaming', 'complete', 'failed')),
  content_md    text,
  provider      text,
  model         text,
  prompt_id     text,
  prompt_version integer,
  prompt_log_id uuid REFERENCES prompt_logs(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  completed_at  timestamptz,
  FOREIGN KEY (prompt_id, prompt_version) REFERENCES prompt_versions (prompt_id, version),
  CHECK ((prompt_id IS NULL) = (prompt_version IS NULL)),
  CHECK (status <> 'complete' OR content_md IS NOT NULL)
);

-- Optional: partial guide text while streaming (deleted when the guide completes).
CREATE TABLE guide_chunks (
  guide_id uuid NOT NULL REFERENCES onboarding_guides(id) ON DELETE CASCADE,
  seq      integer NOT NULL CHECK (seq >= 0),
  text     text NOT NULL,
  PRIMARY KEY (guide_id, seq)
);

-- ============================================================================
-- 9. HISTORY (Evidence module output)
-- ============================================================================

CREATE TABLE hotspots (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  analysis_id         uuid NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
  file_id             uuid NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  rank                integer NOT NULL CHECK (rank >= 1),
  score               numeric(10,4) NOT NULL CHECK (score >= 0),
  commit_count        integer NOT NULL DEFAULT 0 CHECK (commit_count >= 0),
  recent_commit_count integer NOT NULL DEFAULT 0 CHECK (recent_commit_count >= 0),
  author_count        integer NOT NULL DEFAULT 0 CHECK (author_count >= 0),
  status              text NOT NULL DEFAULT 'detected'
                      CHECK (status IN ('detected', 'explained', 'not_explained')),
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (analysis_id, file_id),
  UNIQUE (analysis_id, rank)
);
CREATE INDEX idx_hotspots_file ON hotspots (file_id);

-- Every fact a claim may cite. evidence_key is the id shown to the model (c-1a2b3c4, pr-42, iss-17).
CREATE TABLE evidence_items (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  analysis_id    uuid NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
  evidence_key   text NOT NULL CHECK (evidence_key ~ '^(c|pr|iss|bl|doc)-[A-Za-z0-9]+$'),
  kind           text NOT NULL CHECK (kind IN ('commit', 'pull_request', 'issue', 'blame', 'doc')),
  source_url     text,
  title          text,
  body_excerpt   text,                                    -- trimmed text; originals stay on GitHub
  author_label   text,                                    -- anonymized, e.g. 'author-2'
  occurred_at    timestamptz,
  metadata       jsonb NOT NULL DEFAULT '{}'::jsonb,
  content_sha256 text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (analysis_id, evidence_key)
);
CREATE INDEX idx_evidence_kind_time ON evidence_items (analysis_id, kind, occurred_at DESC);

CREATE TABLE evidence_files (
  evidence_id uuid NOT NULL REFERENCES evidence_items(id) ON DELETE CASCADE,
  file_id     uuid NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  change_type text NOT NULL DEFAULT 'modified'
              CHECK (change_type IN ('added', 'modified', 'deleted', 'renamed', 'mentioned')),
  PRIMARY KEY (evidence_id, file_id)
);
CREATE INDEX idx_evidence_files_file ON evidence_files (file_id);

-- Which evidence was ranked and placed in a hotspot's prompt (audit trail).
CREATE TABLE hotspot_evidence (
  hotspot_id        uuid NOT NULL REFERENCES hotspots(id) ON DELETE CASCADE,
  evidence_id       uuid NOT NULL REFERENCES evidence_items(id) ON DELETE CASCADE,
  relevance_rank    integer NOT NULL CHECK (relevance_rank >= 1),
  relevance_score   numeric(8,4),
  included_in_prompt boolean NOT NULL DEFAULT false,
  PRIMARY KEY (hotspot_id, evidence_id)
);
CREATE INDEX idx_hotspot_evidence_evidence ON hotspot_evidence (evidence_id);

CREATE TABLE case_files (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hotspot_id    uuid NOT NULL UNIQUE REFERENCES hotspots(id) ON DELETE CASCADE,
  title         text,
  summary       text,                                     -- assembled from VERIFIED claims only
  status        text NOT NULL DEFAULT 'none'
                CHECK (status IN ('verified', 'partial', 'none')),
  prompt_log_id uuid REFERENCES prompt_logs(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE claims (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_file_id     uuid NOT NULL REFERENCES case_files(id) ON DELETE CASCADE,
  claim_text       text NOT NULL,
  claim_type       text NOT NULL DEFAULT 'other'
                   CHECK (claim_type IN ('cause', 'design_decision', 'workaround', 'regression_risk', 'other')),
  status           text NOT NULL DEFAULT 'drafted' CHECK (status IN ('drafted', 'verified', 'rejected')),
  rejection_reason text,
  verifier_rules   text[] NOT NULL DEFAULT '{}',          -- rules that passed or failed
  prompt_log_id    uuid REFERENCES prompt_logs(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'rejected' OR rejection_reason IS NOT NULL)
);
CREATE INDEX idx_claims_case_status ON claims (case_file_id, status);

CREATE TABLE claim_evidence (
  claim_id    uuid NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  evidence_id uuid NOT NULL REFERENCES evidence_items(id) ON DELETE CASCADE,
  quote_excerpt text,
  PRIMARY KEY (claim_id, evidence_id)
);
CREATE INDEX idx_claim_evidence_evidence ON claim_evidence (evidence_id);

-- Invariant: a VERIFIED claim must cite at least one evidence item.
-- Deferred so claim and evidence rows can be inserted in the same transaction.
CREATE OR REPLACE FUNCTION check_verified_claim_has_evidence() RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'verified'
     AND NOT EXISTS (SELECT 1 FROM claim_evidence WHERE claim_id = NEW.id) THEN
    RAISE EXCEPTION 'verified claim % has no evidence', NEW.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER trg_claims_verified_needs_evidence
  AFTER INSERT OR UPDATE OF status ON claims
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_verified_claim_has_evidence();

CREATE TABLE era_summaries (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  analysis_id   uuid NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
  period_start  timestamptz NOT NULL,
  period_end    timestamptz NOT NULL,
  summary_text  text NOT NULL,
  prompt_log_id uuid REFERENCES prompt_logs(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end >= period_start)
);
CREATE INDEX idx_era_summaries_analysis ON era_summaries (analysis_id, period_start);

-- ============================================================================
-- 10. CACHES AND LIMITS
-- ============================================================================

-- GitHub responses for conditional requests (public data only in the MVP).
CREATE TABLE github_cache (
  cache_key  text PRIMARY KEY,                            -- e.g. 'GET /repos/o/n/issues/17'
  etag       text,
  response   jsonb NOT NULL,
  user_id    uuid REFERENCES users(id) ON DELETE CASCADE, -- NULL = shareable public data
  fetched_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX idx_github_cache_expires ON github_cache (expires_at);

-- Computed results keyed by (repo, commit, module versions, prompt version, provider, model).
CREATE TABLE result_cache (
  cache_key     text PRIMARY KEY,
  repository_id uuid REFERENCES repositories(id) ON DELETE CASCADE,
  kind          text NOT NULL,
  value         jsonb NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL
);
CREATE INDEX idx_result_cache_expires ON result_cache (expires_at);
CREATE INDEX idx_result_cache_repo    ON result_cache (repository_id);

-- Persistent per-user counters (survive restarts, unlike in-memory limits).
CREATE TABLE rate_limit_counters (
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind         text NOT NULL,                             -- e.g. 'credential_create', 'credential_validate', 'job_create'
  window_start timestamptz NOT NULL,
  count        integer NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (user_id, kind, window_start)
);

CREATE TABLE user_lockouts (
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind         text NOT NULL,                             -- e.g. 'credential_validate'
  locked_until timestamptz NOT NULL,
  PRIMARY KEY (user_id, kind)
);

-- ============================================================================
-- 11. VIEWS
-- ============================================================================

-- A "receipt" = a verified claim plus the evidence behind it.
CREATE VIEW v_receipts AS
SELECT c.id            AS claim_id,
       c.case_file_id,
       cf.hotspot_id,
       h.analysis_id,
       h.file_id,
       f.path,
       c.claim_text,
       c.claim_type,
       c.created_at,
       jsonb_agg(jsonb_build_object(
           'evidence_key', e.evidence_key,
           'kind',         e.kind,
           'title',        e.title,
           'url',          e.source_url,
           'occurred_at',  e.occurred_at
       ) ORDER BY e.occurred_at) AS evidence
FROM claims c
JOIN case_files cf     ON cf.id = c.case_file_id
JOIN hotspots h        ON h.id  = cf.hotspot_id
JOIN files f           ON f.id  = h.file_id
JOIN claim_evidence ce ON ce.claim_id = c.id
JOIN evidence_items e  ON e.id  = ce.evidence_id
WHERE c.status = 'verified'
GROUP BY c.id, c.case_file_id, cf.hotspot_id, h.analysis_id, h.file_id, f.path,
         c.claim_text, c.claim_type, c.created_at;

-- File View: structure and history joined for one file (no model calls).
CREATE VIEW v_file_records AS
SELECT f.analysis_id,
       f.id              AS file_id,
       f.path,
       f.language,
       m.name            AS module_name,
       f.is_entry_point,
       (SELECT count(*) FROM file_dependencies d WHERE d.from_file_id = f.id) AS imports_count,
       (SELECT count(*) FROM file_dependencies d WHERE d.to_file_id   = f.id) AS imported_by_count,
       h.id              AS hotspot_id,
       h.score           AS hotspot_score,
       cf.id             AS case_file_id,
       cf.status         AS case_status
FROM files f
LEFT JOIN modules m     ON m.id = f.module_id
LEFT JOIN hotspots h    ON h.file_id = f.id
LEFT JOIN case_files cf ON cf.hotspot_id = h.id
WHERE NOT f.is_ignored;

-- Usage per job (feeds the usage panel and the evaluation report).
CREATE VIEW v_job_usage AS
SELECT job_id,
       count(*)                                   AS calls,
       count(*) FILTER (WHERE status = 'error')   AS failed_calls,
       coalesce(sum(input_tokens), 0)             AS input_tokens,
       coalesce(sum(output_tokens), 0)            AS output_tokens,
       round(avg(latency_ms))                     AS avg_latency_ms
FROM prompt_logs
WHERE job_id IS NOT NULL
GROUP BY job_id;

-- ============================================================================
-- 12. MAINTENANCE
-- ============================================================================

-- Run this on a schedule (for example every 15 minutes) from the API process.
CREATE OR REPLACE FUNCTION cleanup_expired() RETURNS jsonb AS $$
DECLARE
  n_secrets  integer;
  n_sessions integer;
  n_ghcache  integer;
  n_results  integer;
  n_debug    integer;
  n_counters integer;
  n_lockouts integer;
BEGIN
  DELETE FROM job_secrets WHERE expires_at < now();
  GET DIAGNOSTICS n_secrets = ROW_COUNT;

  DELETE FROM sessions
   WHERE expires_at < now() OR (revoked_at IS NOT NULL AND revoked_at < now() - interval '7 days');
  GET DIAGNOSTICS n_sessions = ROW_COUNT;

  DELETE FROM github_cache WHERE expires_at < now();
  GET DIAGNOSTICS n_ghcache = ROW_COUNT;

  DELETE FROM result_cache WHERE expires_at < now();
  GET DIAGNOSTICS n_results = ROW_COUNT;

  UPDATE prompt_logs
     SET debug_prompt_redacted = NULL, debug_expires_at = NULL
   WHERE debug_expires_at IS NOT NULL AND debug_expires_at < now();
  GET DIAGNOSTICS n_debug = ROW_COUNT;

  DELETE FROM rate_limit_counters WHERE window_start < now() - interval '2 days';
  GET DIAGNOSTICS n_counters = ROW_COUNT;

  DELETE FROM user_lockouts WHERE locked_until < now();
  GET DIAGNOSTICS n_lockouts = ROW_COUNT;

  RETURN jsonb_build_object(
    'job_secrets', n_secrets, 'sessions', n_sessions, 'github_cache', n_ghcache,
    'result_cache', n_results, 'debug_prompts_cleared', n_debug,
    'rate_limit_counters', n_counters, 'user_lockouts', n_lockouts);
END;
$$ LANGUAGE plpgsql;

COMMIT;
```

### 9.2 `002_ai_chat_vectors.sql` (optional: chat history and embeddings; needs pgvector)

```sql
-- ============================================================================
-- Trace Harbor - 002_ai_chat_vectors.sql
-- OPTIONAL migration for the stretch feature "Ask about this repository".
-- Requires the pgvector extension (verify it is available on your Neon plan).
-- Skip this file entirely for the MVP; nothing in 001_core.sql depends on it.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS vector;

-- ----------------------------------------------------------------------------
-- Embeddings (one row per code chunk or evidence item)
-- The column has NO fixed dimension because each user may choose a different
-- embedding model. HNSW indexes are built per dimension with a partial
-- expression index (see below). Never mix vectors from different models:
-- always filter by embedding_model.
-- ----------------------------------------------------------------------------
CREATE TABLE chunk_embeddings (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  analysis_id     uuid NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('code', 'evidence', 'doc')),
  file_id         uuid REFERENCES files(id) ON DELETE CASCADE,
  evidence_id     uuid REFERENCES evidence_items(id) ON DELETE CASCADE,
  chunk_index     integer NOT NULL DEFAULT 0 CHECK (chunk_index >= 0),
  start_line      integer CHECK (start_line IS NULL OR start_line >= 1),
  end_line        integer CHECK (end_line IS NULL OR end_line >= start_line),
  text_content    text NOT NULL,                          -- stored because the clone is deleted
  text_sha256     text NOT NULL,
  token_estimate  integer CHECK (token_estimate IS NULL OR token_estimate >= 0),
  embedding_model text NOT NULL,
  dimension       integer NOT NULL CHECK (dimension BETWEEN 1 AND 2000),
  embedding       vector NOT NULL,
  prompt_log_id   uuid REFERENCES prompt_logs(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (vector_dims(embedding) = dimension),
  CHECK ((kind = 'code'     AND file_id IS NOT NULL)
      OR (kind = 'evidence' AND evidence_id IS NOT NULL)
      OR (kind = 'doc'))
);
CREATE UNIQUE INDEX uq_chunks_file     ON chunk_embeddings (file_id, chunk_index, embedding_model)
  WHERE file_id IS NOT NULL;
CREATE UNIQUE INDEX uq_chunks_evidence ON chunk_embeddings (evidence_id, chunk_index, embedding_model)
  WHERE evidence_id IS NOT NULL;
CREATE INDEX idx_chunks_lookup ON chunk_embeddings (analysis_id, embedding_model);

-- Vector index for one embedding size (example: 768 dimensions).
-- HNSW: no training step, good recall, fine at this small scale. Cosine distance.
-- Add one more partial index per dimension you actually use (for example 1536).
CREATE INDEX idx_chunks_hnsw_768 ON chunk_embeddings
  USING hnsw ((embedding::vector(768)) vector_cosine_ops)
  WHERE dimension = 768;

-- IVFFlat alternative (build it AFTER the table has data, and size "lists" to the row count):
-- CREATE INDEX idx_chunks_ivf_768 ON chunk_embeddings
--   USING ivfflat ((embedding::vector(768)) vector_cosine_ops) WITH (lists = 50)
--   WHERE dimension = 768;

-- Query pattern (must use the SAME expression and predicate to hit the index):
--   SELECT id, text_content, embedding::vector(768) <=> $1::vector(768) AS distance
--   FROM chunk_embeddings
--   WHERE analysis_id = $2 AND embedding_model = $3 AND dimension = 768
--   ORDER BY embedding::vector(768) <=> $1::vector(768)
--   LIMIT 8;

-- ----------------------------------------------------------------------------
-- Chat history for "Ask about this repository"
-- Stored ONLY if the user enables it (users.settings.store_chat_history = true).
-- Otherwise the conversation lives in the browser and nothing is written here.
-- ----------------------------------------------------------------------------
CREATE TABLE chat_sessions (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  repository_id        uuid NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  analysis_id          uuid NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
  title                text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  last_message_at      timestamptz,
  retention_expires_at timestamptz NOT NULL DEFAULT (now() + interval '30 days')
);
CREATE INDEX idx_chat_sessions_user ON chat_sessions (user_id, last_message_at DESC);
CREATE INDEX idx_chat_sessions_ttl  ON chat_sessions (retention_expires_at);

CREATE TABLE chat_messages (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id    uuid NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  seq           integer NOT NULL CHECK (seq >= 1),
  role          text NOT NULL CHECK (role IN ('user', 'assistant')),
  content       text NOT NULL,
  status        text NOT NULL DEFAULT 'complete'
                CHECK (status IN ('streaming', 'complete', 'aborted', 'error')),
  prompt_log_id uuid REFERENCES prompt_logs(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, seq)
);

-- Which chunks an answer cites (validated against the chunks that were in the prompt).
CREATE TABLE chat_message_citations (
  message_id uuid NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  chunk_id   uuid NOT NULL REFERENCES chunk_embeddings(id) ON DELETE CASCADE,
  rank       integer NOT NULL CHECK (rank >= 1),
  PRIMARY KEY (message_id, chunk_id)
);
CREATE INDEX idx_chat_citations_chunk ON chat_message_citations (chunk_id);

CREATE OR REPLACE FUNCTION cleanup_expired_chat() RETURNS integer AS $$
DECLARE n integer;
BEGIN
  DELETE FROM chat_sessions WHERE retention_expires_at < now();
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$ LANGUAGE plpgsql;

COMMIT;
```

---

## 10. Example Data and Query Patterns

### 10.1 `003_example_data.sql` (fake example rows; not a migration)

```sql
-- ============================================================================
-- Trace Harbor - 003_example_data.sql
-- EXAMPLE RECORDS ONLY. Fake data for documentation and tests. Not a migration.
-- Run after 001_core.sql (and 002_ai_chat_vectors.sql if you want the AI chat rows).
-- Everything is in one transaction because the "verified claim needs evidence"
-- rule is checked at COMMIT time.
-- ============================================================================

BEGIN;

-- Users --------------------------------------------------------------------
INSERT INTO users (id, github_id, github_login, display_name, avatar_url, settings)
VALUES ('00000000-0000-4000-8000-000000000001', 4242001, 'demo-dev', 'Demo Developer',
        'https://avatars.example.com/u/4242001', '{"store_chat_history": true}');

-- Prompt registry (synced from /packages/prompts at app start) ---------------
INSERT INTO prompt_versions (prompt_id, version, task, content_sha256, schema_sha256,
                             default_temperature, max_output_tokens, input_token_budget, notes)
VALUES
 ('claim_draft',      1, 'claim_draft',      'a1f0c2...demo', 'b7d9e4...demo', 0.10, 800,  4000, 'first version'),
 ('onboarding_guide', 1, 'onboarding_guide', 'c3e8aa...demo', NULL,            0.30, 1500, 6000, 'first version'),
 ('ask_repo',         1, 'ask_repo',         'd5b2f1...demo', NULL,            0.20, 800,  6000, 'stretch feature');

-- Repository -----------------------------------------------------------------
INSERT INTO repositories (id, user_id, owner, name, url, default_branch, visibility, size_kb, primary_language)
VALUES ('00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000001',
        'acme', 'orders-api', 'https://github.com/acme/orders-api', 'main', 'public', 5200, 'TypeScript');

-- Provider credential (all binary values are FAKE; real ones come from AES-256-GCM) ----
INSERT INTO provider_credentials (id, user_id, provider, label, model, key_ciphertext, key_iv,
                                  key_auth_tag, key_version, key_last4, last_validated_at)
VALUES ('00000000-0000-4000-8000-000000000020', '00000000-0000-4000-8000-000000000001',
        'gemini', 'My free Gemini key', 'example-model-name',
        decode('9f3a1c5be0d24477aa10c3e4f5a6b7c8d9', 'hex'),
        decode('00112233445566778899aabb', 'hex'),
        decode('ffeeddccbbaa99887766554433221100', 'hex'),
        1, 'x9Qz', now());

-- Job, steps, events -----------------------------------------------------------
INSERT INTO jobs (id, user_id, repository_id, credential_id, idempotency_key, state,
                  options, estimate, started_at, finished_at, heartbeat_at)
VALUES ('00000000-0000-4000-8000-000000000030', '00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000020',
        'web-7f3c2a10', 'completed',
        '{"max_hotspots": 10, "max_model_calls": 60}',
        '{"calls": 24, "input_tokens": 96000, "output_tokens": 18600, "note": "estimate"}',
        now() - interval '9 minutes', now(), now());

INSERT INTO job_steps (id, job_id, step_key, seq, state, attempts, started_at, finished_at)
VALUES
 ('00000000-0000-4000-8000-000000000031', '00000000-0000-4000-8000-000000000030', 'clone',  1, 'completed', 1, now() - interval '9 minutes', now() - interval '8 minutes'),
 ('00000000-0000-4000-8000-000000000032', '00000000-0000-4000-8000-000000000030',
  'claims:00000000-0000-4000-8000-000000000080', 2, 'completed', 1, now() - interval '5 minutes', now() - interval '4 minutes');

INSERT INTO job_events (job_id, type, payload)
VALUES ('00000000-0000-4000-8000-000000000030', 'step_started',   '{"step": "clone"}'),
       ('00000000-0000-4000-8000-000000000030', 'step_completed', '{"step": "clone", "ms": 41000}'),
       ('00000000-0000-4000-8000-000000000030', 'completed',      '{"calls": 24}');

-- Analysis ----------------------------------------------------------------------
INSERT INTO analyses (id, repository_id, job_id, commit_hash, branch, history_commit_limit,
                      module_versions, status, files_analyzed, files_ignored, caps_applied, completed_at)
VALUES ('00000000-0000-4000-8000-000000000040', '00000000-0000-4000-8000-000000000010',
        '00000000-0000-4000-8000-000000000030',
        '3f2a9c1d8e7b6a5f4c3d2e1f0a9b8c7d6e5f4a3b', 'main', 1000,
        '{"architecture": "0.1.0", "evidence": "0.1.0"}', 'complete', 84, 312,
        '{"hotspots": "limited to 10"}', now());

-- AI usage log (metadata and hashes only; no prompt or response text) --------------
INSERT INTO prompt_logs (id, user_id, job_id, step_id, task, provider, model, prompt_id, prompt_version,
                         attempt, status, input_tokens, output_tokens, latency_ms, temperature,
                         prompt_sha256, response_sha256, redaction_count, evidence_item_count)
VALUES
 ('00000000-0000-4000-8000-000000000050', '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000030', '00000000-0000-4000-8000-000000000032',
  'claim_draft', 'gemini', 'example-model-name', 'claim_draft', 1,
  1, 'ok', 3850, 410, 6200, 0.10, 'e1a9...demo', 'f2b8...demo', 1, 3),
 ('00000000-0000-4000-8000-000000000051', '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000030', NULL,
  'onboarding_guide', 'gemini', 'example-model-name', 'onboarding_guide', 1,
  1, 'ok', 5900, 1180, 14800, 0.30, 'a3c7...demo', 'b4d6...demo', 0, NULL);

-- Failed first attempt, then a retry (shows retry_of and error codes) ---------------
INSERT INTO prompt_logs (id, user_id, job_id, task, provider, model, prompt_id, prompt_version,
                         attempt, retry_of, status, error_code, latency_ms)
VALUES ('00000000-0000-4000-8000-000000000052', '00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000030', 'claim_draft', 'gemini', 'example-model-name',
        'claim_draft', 1, 1, NULL, 'error', 'RATE_LIMITED', 350),
       ('00000000-0000-4000-8000-000000000053', '00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000030', 'claim_draft', 'gemini', 'example-model-name',
        'claim_draft', 1, 2, '00000000-0000-4000-8000-000000000052', 'ok', NULL, 5900);

-- Structure ------------------------------------------------------------------------
INSERT INTO modules (id, analysis_id, name, path_prefix, summary_text, summary_status)
VALUES ('00000000-0000-4000-8000-000000000060', '00000000-0000-4000-8000-000000000040',
        'api', 'src/api/', 'HTTP routes for orders and payments.', 'generated');

INSERT INTO files (id, analysis_id, path, language, size_bytes, line_count, module_id, is_entry_point)
VALUES
 ('00000000-0000-4000-8000-000000000071', '00000000-0000-4000-8000-000000000040', 'src/server.ts',     'TypeScript', 2100, 74,  '00000000-0000-4000-8000-000000000060', true),
 ('00000000-0000-4000-8000-000000000072', '00000000-0000-4000-8000-000000000040', 'src/db/retry.ts',   'TypeScript', 1800, 61,  NULL, false),
 ('00000000-0000-4000-8000-000000000073', '00000000-0000-4000-8000-000000000040', 'src/api/routes.ts', 'TypeScript', 5400, 188, '00000000-0000-4000-8000-000000000060', false);

INSERT INTO files (analysis_id, path, is_ignored, ignore_reason)
VALUES ('00000000-0000-4000-8000-000000000040', 'package-lock.json', true, 'lock file');

INSERT INTO file_dependencies (analysis_id, from_file_id, to_file_id, kind)
VALUES ('00000000-0000-4000-8000-000000000040', '00000000-0000-4000-8000-000000000071', '00000000-0000-4000-8000-000000000073', 'import'),
       ('00000000-0000-4000-8000-000000000040', '00000000-0000-4000-8000-000000000073', '00000000-0000-4000-8000-000000000072', 'import');
INSERT INTO file_dependencies (analysis_id, from_file_id, to_external, kind)
VALUES ('00000000-0000-4000-8000-000000000040', '00000000-0000-4000-8000-000000000071', 'fastify', 'import');

INSERT INTO entry_points (analysis_id, file_id, kind, detail)
VALUES ('00000000-0000-4000-8000-000000000040', '00000000-0000-4000-8000-000000000071', 'server', 'starts the HTTP server');

INSERT INTO onboarding_guides (id, analysis_id, status, content_md, provider, model, prompt_id, prompt_version,
                               prompt_log_id, completed_at)
VALUES ('00000000-0000-4000-8000-0000000000c0', '00000000-0000-4000-8000-000000000040', 'complete',
        '# Orders API' || E'\n\n' || 'Start at `src/server.ts`, then read `src/api/routes.ts`.',
        'gemini', 'example-model-name', 'onboarding_guide', 1,
        '00000000-0000-4000-8000-000000000051', now());

-- History --------------------------------------------------------------------------
INSERT INTO hotspots (id, analysis_id, file_id, rank, score, commit_count, recent_commit_count, author_count, status)
VALUES ('00000000-0000-4000-8000-000000000080', '00000000-0000-4000-8000-000000000040',
        '00000000-0000-4000-8000-000000000072', 1, 8.7500, 23, 6, 4, 'explained');

INSERT INTO evidence_items (id, analysis_id, evidence_key, kind, source_url, title, body_excerpt,
                            author_label, occurred_at, metadata)
VALUES
 ('00000000-0000-4000-8000-000000000091', '00000000-0000-4000-8000-000000000040', 'c-1a2b3c4', 'commit',
  'https://github.com/acme/orders-api/commit/1a2b3c4', 'Add retry with backoff to DB connect',
  'Connection pool exhaustion caused duplicate orders; retry now waits and reuses the pool.',
  'author-2', now() - interval '400 days', '{"files_changed": 2}'),
 ('00000000-0000-4000-8000-000000000092', '00000000-0000-4000-8000-000000000040', 'iss-17', 'issue',
  'https://github.com/acme/orders-api/issues/17', 'Duplicate orders after DB timeout',
  'Customers charged twice when the database timed out during checkout.',
  'author-1', now() - interval '410 days', '{"state": "closed"}'),
 ('00000000-0000-4000-8000-000000000093', '00000000-0000-4000-8000-000000000040', 'pr-42', 'pull_request',
  'https://github.com/acme/orders-api/pull/42', 'Fix duplicate orders (closes #17)',
  'Adds idempotent retry. Do not remove the jitter; it prevents retry storms.',
  'author-2', now() - interval '399 days', '{"merged": true}');

INSERT INTO evidence_files (evidence_id, file_id, change_type)
VALUES ('00000000-0000-4000-8000-000000000091', '00000000-0000-4000-8000-000000000072', 'modified'),
       ('00000000-0000-4000-8000-000000000093', '00000000-0000-4000-8000-000000000072', 'modified'),
       ('00000000-0000-4000-8000-000000000092', '00000000-0000-4000-8000-000000000072', 'mentioned');

INSERT INTO hotspot_evidence (hotspot_id, evidence_id, relevance_rank, relevance_score, included_in_prompt)
VALUES ('00000000-0000-4000-8000-000000000080', '00000000-0000-4000-8000-000000000091', 1, 0.9200, true),
       ('00000000-0000-4000-8000-000000000080', '00000000-0000-4000-8000-000000000093', 2, 0.8800, true),
       ('00000000-0000-4000-8000-000000000080', '00000000-0000-4000-8000-000000000092', 3, 0.7100, true);

INSERT INTO case_files (id, hotspot_id, title, summary, status, prompt_log_id)
VALUES ('00000000-0000-4000-8000-0000000000a0', '00000000-0000-4000-8000-000000000080',
        'Why src/db/retry.ts retries with jitter',
        'Added after duplicate orders were charged during database timeouts.', 'verified',
        '00000000-0000-4000-8000-000000000050');

INSERT INTO claims (id, case_file_id, claim_text, claim_type, status, verifier_rules, prompt_log_id)
VALUES ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000a0',
        'The retry logic was added to stop duplicate orders caused by database timeouts.',
        'cause', 'verified', ARRAY['evidence_exists', 'touches_file', 'key_facts_present'],
        '00000000-0000-4000-8000-000000000050');
INSERT INTO claims (id, case_file_id, claim_text, claim_type, status, rejection_reason, verifier_rules, prompt_log_id)
VALUES ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000a0',
        'The jitter was added to satisfy a PCI audit.', 'design_decision', 'rejected',
        'cited evidence does not mention an audit', ARRAY['key_facts_present'],
        '00000000-0000-4000-8000-000000000050');

INSERT INTO claim_evidence (claim_id, evidence_id, quote_excerpt)
VALUES ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-000000000091', 'duplicate orders'),
       ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-000000000092', 'charged twice'),
       ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-000000000093', NULL);

INSERT INTO era_summaries (analysis_id, period_start, period_end, summary_text)
VALUES ('00000000-0000-4000-8000-000000000040', now() - interval '2 years', now() - interval '1 year',
        'Early period focused on core order flow; reliability fixes began after the first incident.');

-- Caches and limits ----------------------------------------------------------------
INSERT INTO github_cache (cache_key, etag, response, expires_at)
VALUES ('GET /repos/acme/orders-api/issues/17', 'W/"abc123"', '{"number": 17, "state": "closed"}',
        now() + interval '1 day');

INSERT INTO result_cache (cache_key, repository_id, kind, value, expires_at)
VALUES ('orders-api|3f2a9c1|arch0.1.0|claim_draft:1|gemini|example-model-name',
        '00000000-0000-4000-8000-000000000010', 'claims', '{"hotspot_count": 1}', now() + interval '30 days');

INSERT INTO rate_limit_counters (user_id, kind, window_start, count)
VALUES ('00000000-0000-4000-8000-000000000001', 'credential_validate', date_trunc('hour', now()), 2);

INSERT INTO sessions (user_id, token_hash, expires_at)
VALUES ('00000000-0000-4000-8000-000000000001', 'sha256:demo-token-hash', now() + interval '7 days');

COMMIT;

-- ============================================================================
-- Optional rows for 002_ai_chat_vectors.sql (illustrative 3-dimension vector;
-- real vectors have the dimension of the chosen embedding model, e.g. 768).
-- ============================================================================
BEGIN;

INSERT INTO chunk_embeddings (id, analysis_id, kind, file_id, chunk_index, start_line, end_line,
                              text_content, text_sha256, token_estimate, embedding_model, dimension, embedding)
VALUES ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-000000000040', 'code',
        '00000000-0000-4000-8000-000000000072', 0, 1, 40,
        'export async function withRetry(fn) { /* ...first 40 lines... */ }', 'sha256:demo-chunk', 120,
        'demo-embed-3d', 3, '[0.01,-0.02,0.03]');

INSERT INTO chat_sessions (id, user_id, repository_id, analysis_id, title, last_message_at)
VALUES ('00000000-0000-4000-8000-0000000000d0', '00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000040',
        'Why is there a retry?', now());

INSERT INTO prompt_logs (id, user_id, task, provider, model, prompt_id, prompt_version, status,
                         input_tokens, output_tokens, latency_ms)
VALUES ('00000000-0000-4000-8000-000000000054', '00000000-0000-4000-8000-000000000001',
        'ask_repo', 'gemini', 'example-model-name', 'ask_repo', 1, 'ok', 2100, 220, 3100);

INSERT INTO chat_messages (id, session_id, seq, role, content, status, prompt_log_id)
VALUES ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000d0', 1, 'user',
        'Why does retry.ts use jitter?', 'complete', NULL),
       ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000d0', 2, 'assistant',
        'The pull request notes say jitter prevents retry storms (pr-42).', 'complete',
        '00000000-0000-4000-8000-000000000054');

INSERT INTO chat_message_citations (message_id, chunk_id, rank)
VALUES ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-4000-8000-0000000000e1', 1);

COMMIT;
```

### 10.2 `004_query_patterns.sql` (common queries; tested against the example data)

```sql
-- ============================================================================
-- Trace Harbor - 004_query_patterns.sql
-- Common queries. $1, $2 ... are bind parameters in the application.
-- Every query that touches user data filters by the owner (user_id).
-- ============================================================================

-- Q1. File View: structure + history for one file (no model calls).
--     Ownership is enforced by joining through repositories.
SELECT fr.*
FROM v_file_records fr
JOIN analyses a     ON a.id = fr.analysis_id
JOIN repositories r ON r.id = a.repository_id
WHERE r.user_id = '00000000-0000-4000-8000-000000000001'
  AND fr.analysis_id = '00000000-0000-4000-8000-000000000040'
  AND fr.path = 'src/db/retry.ts';

-- Q2. Receipts (verified claims with their evidence) for one file.
SELECT rc.claim_text, rc.claim_type, rc.evidence
FROM v_receipts rc
WHERE rc.analysis_id = '00000000-0000-4000-8000-000000000040'
  AND rc.path = 'src/db/retry.ts'
ORDER BY rc.created_at;

-- Q3. What depends on a file (dependents) and what it depends on.
SELECT 'imported_by' AS direction, f.path
FROM file_dependencies d JOIN files f ON f.id = d.from_file_id
WHERE d.to_file_id = '00000000-0000-4000-8000-000000000072'
UNION ALL
SELECT 'imports', COALESCE(f.path, d.to_external)
FROM file_dependencies d LEFT JOIN files f ON f.id = d.to_file_id
WHERE d.from_file_id = '00000000-0000-4000-8000-000000000072';

-- Q4. Hotspot list with explanation status, most important first.
SELECT h.rank, f.path, h.score, h.status, cf.status AS case_status
FROM hotspots h
JOIN files f ON f.id = h.file_id
LEFT JOIN case_files cf ON cf.hotspot_id = h.id
WHERE h.analysis_id = '00000000-0000-4000-8000-000000000040'
ORDER BY h.rank;

-- Q5. Replay missed job events after a reconnect (Last-Event-ID = 1).
SELECT id, type, payload
FROM job_events
WHERE job_id = '00000000-0000-4000-8000-000000000030' AND id > 1
ORDER BY id;

-- Q6. Startup recovery: running jobs with no heartbeat for 5 minutes become 'interrupted'.
UPDATE jobs SET state = 'interrupted'
WHERE state = 'running' AND heartbeat_at < now() - interval '5 minutes'
RETURNING id;

-- Q7. Quality metrics: claim verification pass rate per prompt version and model.
SELECT pl.prompt_id, pl.prompt_version, pl.model,
       count(*) FILTER (WHERE c.status = 'verified')                         AS verified,
       count(*) FILTER (WHERE c.status = 'rejected')                         AS rejected,
       round(100.0 * count(*) FILTER (WHERE c.status = 'verified')
             / NULLIF(count(*) FILTER (WHERE c.status IN ('verified','rejected')), 0), 1) AS pass_rate_pct
FROM claims c
JOIN prompt_logs pl ON pl.id = c.prompt_log_id
GROUP BY pl.prompt_id, pl.prompt_version, pl.model;

-- Q8. Error mix by provider (feeds the evaluation report).
SELECT provider, model, error_code, count(*) AS n
FROM prompt_logs
WHERE status = 'error'
GROUP BY provider, model, error_code
ORDER BY n DESC;

-- Q9. Resume a paused job: which steps are still to do, in order.
SELECT step_key, seq, state, attempts
FROM job_steps
WHERE job_id = '00000000-0000-4000-8000-000000000030' AND state IN ('pending', 'failed')
ORDER BY seq;

-- Q10. Storage meter: size of the biggest tables (admin page).
SELECT relname AS table_name,
       pg_size_pretty(pg_total_relation_size(relid)) AS total_size
FROM pg_catalog.pg_statio_user_tables
ORDER BY pg_total_relation_size(relid) DESC
LIMIT 10;

-- Q11. Delete everything a user owns ("delete my data"): one statement, cascades.
-- DELETE FROM users WHERE id = $1;

-- Q12. Vector retrieval for "Ask about this repository" (needs 002 migration).
--      Same expression and predicate as the HNSW index, so the index is used.
-- SELECT id, text_content,
--        embedding::vector(768) <=> $1::vector(768) AS distance
-- FROM chunk_embeddings
-- WHERE analysis_id = $2 AND embedding_model = $3 AND dimension = 768
-- ORDER BY embedding::vector(768) <=> $1::vector(768)
-- LIMIT 8;
```

---

## 11. How This Schema Was Verified

All SQL in this document was run on a real PostgreSQL 16.16 instance with pgvector 0.6.0:

1. `001_core.sql` and `002_ai_chat_vectors.sql` applied with no errors.
2. `003_example_data.sql` loaded in one transaction.
3. Rules 1 to 10 in section 6 were each triggered on purpose and failed with the expected error; a valid keyless Ollama credential passed.
4. Deleting the example user removed all related rows in every table (rule 11), then was rolled back.
5. `cleanup_expired()` and `cleanup_expired_chat()` ran without error.
6. The vector query in section 7.1 used the HNSW index (confirmed with `EXPLAIN` using 200 random 768-dimension vectors).
7. All queries in section 10.2 ran against the example data.

This does **not** prove performance at scale, and it was not run on Neon itself. Run the migrations once on a new Neon project early in Phase 1 and re-check the extension availability.

---

## 12. Implementation Notes for the Coding Agent

- **Migrations:** commit the SQL files as the first migration set. Use Drizzle either by introspecting the database (`drizzle-kit pull`) or by writing the Drizzle schema to match these files; **the SQL files are the source of truth**.
- **pg-boss:** let it create its own schema on first start. Do not edit its tables.
- **Prompt registry:** on app start, upsert every prompt in `/packages/prompts` into `prompt_versions` (id, version, hashes). Writing a `prompt_logs` row with an unknown version fails by design.
- **Transactions:** insert a verified claim and its `claim_evidence` rows in the **same transaction**; the evidence rule is checked at commit.
- **Ownership:** every API query must filter by the owner through the repository chain (see Q1). Add automated cross-user tests for each route.
- **Secrets:** never log or return `key_ciphertext`, `key_iv`, `key_auth_tag`, or `job_secrets` rows. Use column lists in queries instead of `SELECT *` on those tables.
- **Scheduled cleanup:** call `SELECT cleanup_expired();` every 15 minutes from the API process (not from a database scheduler, which free plans may not provide).
- **Orphan recovery:** on startup run query Q6 so jobs killed by a host restart become `interrupted` and can be resumed.
- **Storage guard:** check table sizes (Q10) in the admin page and enforce per-user analysis limits.
- **No raw prompts:** store only hashes and token counts in `prompt_logs`. Only enable `debug_prompt_redacted` temporarily, with an expiry, and never in production by default.
- **Time:** always create timestamps in UTC.

## 13. Open Items

| # | Item | Resolve |
|---|---|---|
| 1 | Confirm pgvector is available on the Neon plan you use (only needed for the optional Q&A feature) | Phase 1 |
| 2 | Run the migrations on a fresh Neon project and check for any extension or permission differences | Phase 1 |
| 3 | Confirm the exact columns the two upstream modules can supply (for example hotspot signals, blame data) and adjust `hotspots` and `evidence_items.metadata` | Phase 1 spike |
| 4 | Update `TRD.md` and `BYOK_SPEC.md` job states to include `interrupted` | Before build |
| 5 | Update `SYSTEM_ARCHITECTURE.md` to refer to `v_file_records` instead of a `file_records` table | Before build |
| 6 | Decide retention defaults (analyses per user, chat retention days, cache lifetimes) after measuring real sizes | After first measured run |
| 7 | Decide whether to store `claims.verifier_rules` as free text (as now) or a fixed list once the verifier rules are final | Phase 2 |
| 8 | Add an index per embedding dimension only when a second embedding model is actually supported | Stretch feature |
