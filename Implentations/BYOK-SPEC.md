# Trace Harbor: Bring-Your-Own-Key (BYOK) Specification

|**Status**|**DEFERRED — post-MVP** (design reference only; not part of the MVP build)|
|**Audience**|Human maintainer and AI coding agents (Codex, OpenCode, Antigravity)|
|**Scope**|How users supply, store, validate, use and delete their own LLM API keys|
|**Depends on**|Model adapter, in-process job runner, PostgreSQL schema, Auth (GitHub OAuth)|

> **Deferred notice:** This feature is **not in the MVP** (see `DOCS/PRD.md` section 14). In the MVP, one server-side model configuration is used for all jobs: environment variables `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` (optional `LLM_MODEL_GUIDE`), through one OpenAI-compatible adapter (`DOCS/TRD.md` section 4). There is no BYOK settings UI, no encrypted credential storage, and no session-only keys. Keep this file only as a reference for a later BYOK feature.
>
> If this feature is built later, read this whole file before writing code and follow the **Requirements** and **Acceptance Criteria** literally. If something here conflicts with another document, stop and ask the maintainer instead of guessing.

---

## 1. Purpose and Context

Trace Harbor is an open-source, planned codebase-understanding platform with two analysis modules (our own small architecture map module for structure, reused ColdCase for history) inside a 3-tier architecture (Frontend, Backend, Database). Both modules call an LLM through the model adapter.

This deferred design assumes the maintainer does **not** provide any shared LLM key and every user supplies their own provider key. This removes shared-quota and cost problems, but the backend then holds other people's secrets, so key handling is a core security requirement. (The MVP instead uses one server-side env-configured model; see the deferred notice above.)

## 2. Goals and Non-Goals

### Goals

- G1. A user can add a key for a supported provider, and the app verifies it works.
- G2. Keys are never exposed to the browser after entry, never logged, and encrypted at rest.
- G3. A "session-only" mode where the key is never stored long-term.
- G4. Each analysis job uses the key and provider of the user who started it, and no other.
- G5. Provider rate-limit and quota errors lead to a paused, resumable job and a clear message, not a silent failure.
- G6. Self-hosters can run the whole system with environment variables only.

### Non-Goals (do not build)

- No billing, credits, or resale of model access.
- No shared or pooled keys across users.
- No team or organization key sharing in the MVP.
- No automatic key rotation or external secrets manager integration in the MVP (documented as a future option).

## 3. Definitions

|Term|Meaning|
|---|---|
|Provider|An LLM service the user chooses, for example Gemini, Groq, OpenRouter, a generic OpenAI-compatible endpoint, or local Ollama|
|Credential|A user's saved provider configuration: provider, optional base URL, model, and encrypted key|
|Stored mode|The encrypted key is saved and reusable across jobs|
|Session-only mode|The key is used for one job and deleted when the job ends|
|Worker|The background process that runs analysis jobs|

## 4. Supported Providers (MVP)

|Provider id|Notes|
|---|---|
|`gemini`|Google AI Studio API key|
|`groq`|Groq API key|
|`openrouter`|OpenRouter key; free models are allowed|
|`openai_compatible`|User supplies base URL, key and model name; covers many other services|
|`ollama`|Local or self-hosted endpoint; key optional; base URL required|

Requirements:

- R-P1. Providers are implemented behind one interface (section 8). Adding a provider must not require changes outside the provider folder and one registry entry.
- R-P2. Model names are **user-selectable text or a list fetched from the provider**, never hard-coded as the only option. Free model identifiers change often.
- R-P3. `ollama` and `openai_compatible` base URLs must pass the URL safety checks in section 6.4.

## 5. User Flows

### 5.1 Add a key (stored mode)

1. User opens Settings, then Model Provider, and chooses a provider, enters the key (and base URL or model if required).
2. Frontend sends the key once over HTTPS to `POST /api/credentials`.
3. Backend runs a **validation call** (section 8.3). On failure it returns a normalized error and stores nothing.
4. On success the backend encrypts and saves the key and returns a credential summary containing **no key material**.

### 5.2 Run an analysis with a stored credential

1. User picks a repository and a credential (or the default one).
2. Backend shows a **usage estimate** (section 10) before the job is queued.
3. The job references `credential_id` only. The key itself is never placed in the queue payload.
4. The worker loads and decrypts the credential in memory, runs the job, and discards the plaintext.

### 5.3 Run an analysis in session-only mode

1. User chooses "Use for this run only" and enters a key.
2. Backend validates it, then stores it in a **short-lived encrypted job secret** (section 7.3), tied to the job id.
3. The worker uses it, and the job secret is deleted when the job reaches a final state, or after a maximum lifetime (default 6 hours), whichever comes first.

### 5.4 Delete a key

`DELETE /api/credentials/:id` removes the ciphertext immediately. Running jobs that depend on it move to `failed` with error code `CREDENTIAL_DELETED`.

### 5.5 Provider limit reached mid-job

1. The provider adapter returns a normalized `RATE_LIMITED` or `QUOTA_EXHAUSTED` error.
2. The worker retries with backoff for short limits. For long limits, or when retries are exhausted, the job state becomes `paused_rate_limited` and records `resume_after` when known.
3. The user sees a clear message and can resume, switch credential, or cancel. Completed work is kept so resuming does not redo finished steps.

## 6. Security Requirements

### 6.1 Handling rules (all MUST)

- S1. Keys are accepted only over HTTPS (HTTP is allowed only when `NODE_ENV=development`).
- S2. After submission, **no API response ever contains the key**. The UI may show the provider name, a label, and at most the last 4 characters.
- S3. Keys are **never written to logs, error messages, analytics, job payloads, queue messages, or database rows in plaintext**. Use a redaction helper on all log output and on error objects.
- S4. Keys are held in memory only as long as a request or job step needs them.
- S5. Frontend does not store keys in `localStorage`, `sessionStorage`, cookies or URLs. The input is cleared after submit.
- S6. Keys are never included in git history, example files, test snapshots, or documentation. Provide `.env.example` with empty values only.
- S7. Any request that reads or writes credentials requires an authenticated user and must check that the credential belongs to that user (no cross-user access).

### 6.2 Encryption at rest

- Use **AES-256-GCM** from the language's standard cryptography library. Do not implement your own crypto.
- A fresh random 12-byte IV per encryption. Store `iv`, `auth_tag` and `ciphertext` separately.
- The encryption key comes from the environment variable `CREDENTIAL_ENCRYPTION_KEY` (32 random bytes, base64). The app **refuses to start** if it is missing or the wrong length.
- Store a `key_version` integer with each record so the encryption key can be rotated later. MVP supports one active version, but code must read the version field.
- Bind each record to its owner by passing `user_id` and `credential_id` as **additional authenticated data (AAD)** so a ciphertext copied to another row fails to decrypt.

### 6.3 Logging and redaction

- Provide one shared `redact()` utility that masks anything matching a stored key, common key patterns (for example long strings after `Bearer`, `key=`, `apikey`), and request headers named `authorization` or `x-api-key`.
- HTTP request logging must exclude request bodies on all `/api/credentials*` routes.
- Add a test that fails if a known fake key ever appears in captured log output.

### 6.4 URL safety (SSRF protection) for custom base URLs

Because users can enter a base URL, the backend could be tricked into calling internal addresses.

- Only `https://` URLs are allowed for hosted deployments. `http://` is allowed only for `ollama` when `ALLOW_LOCAL_PROVIDERS=true` (self-hosted mode).
- In hosted mode, resolve the hostname and **reject** private, loopback and link-local ranges (for example `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, and IPv6 equivalents). Re-check after redirects, and do not follow more than 2 redirects.
- Set a request timeout (default 60 s) and a maximum response size.

### 6.5 Abuse and rate limits (protect the free-tier hosting)

- Limit credential creation and validation calls per user (default 10 per hour).
- Limit validation calls globally to prevent the app being used as a key-guessing tool (default: lock the user for 15 minutes after 5 consecutive failed validations).
- Maximum credentials per user: 5.

### 6.6 Privacy notice shown in the UI

When a user saves or selects a provider, show a short notice: _"Your code snippets are sent to this provider using your key. The provider's terms decide how that data is used. Some free tiers may use prompts to improve their products, so use a paid tier or local Ollama for private repositories."_ Show the notice once per credential and link to the provider's own terms.

## 7. Data Model

### 7.1 Table `provider_credentials`

|Column|Type|Notes|
|---|---|---|
|`id`|uuid, primary key||
|`user_id`|uuid, not null, indexed|owner|
|`provider`|text, not null|one of the provider ids|
|`label`|text, not null|user-chosen name|
|`base_url`|text, nullable|for `openai_compatible` and `ollama`|
|`model`|text, not null|default model|
|`key_ciphertext`|bytea, nullable|null allowed for keyless Ollama|
|`key_iv`|bytea, nullable||
|`key_auth_tag`|bytea, nullable||
|`key_version`|int, not null, default 1||
|`key_last4`|text, nullable|display only|
|`last_validated_at`|timestamptz, nullable||
|`created_at`, `updated_at`|timestamptz||

### 7.2 Table `jobs` (additions)

|Column|Type|Notes|
|---|---|---|
|`credential_id`|uuid, nullable|stored mode|
|`uses_session_secret`|boolean, default false|session-only mode|
|`state`|text|`queued`, `running`, `paused_rate_limited`, `failed`, `completed`, `cancelled`|
|`resume_after`|timestamptz, nullable||
|`last_error_code`|text, nullable|normalized code, never raw provider text containing secrets|
|`progress`|jsonb|completed steps, so a resume skips finished work|

### 7.3 Table `job_secrets` (session-only mode)

|Column|Type|Notes|
|---|---|---|
|`job_id`|uuid, primary key||
|`ciphertext`, `iv`, `auth_tag`, `key_version`|bytea/int|same encryption scheme as 6.2|
|`expires_at`|timestamptz, not null|default now + 6 hours|

A cleanup task deletes expired rows every 15 minutes. The row is also deleted when the job completes, fails, or is cancelled.

## 8. Provider Adapter Interface

### 8.1 Contract

```ts
interface ProviderAdapter {
  id: string;
  validate(cfg: ProviderConfig): Promise<ValidationResult>;
  listModels?(cfg: ProviderConfig): Promise<string[]>;
  generate(cfg: ProviderConfig, req: GenerateRequest): Promise<GenerateResponse>;
  estimateTokens?(text: string): number;
}

interface ProviderConfig {
  provider: string;
  baseUrl?: string;
  model: string;
  apiKey?: string; // plaintext, in memory only, never logged
}

interface GenerateRequest {
  system?: string;
  messages: { role: "user" | "assistant"; content: string }[];
  maxOutputTokens: number;
  temperature?: number;
  jsonMode?: boolean; // ask for structured JSON output when supported
}

interface GenerateResponse {
  text: string;
  usage: { inputTokens: number; outputTokens: number }; // best effort
  latencyMs: number;
}
```

### 8.2 Normalized errors

Every adapter converts provider-specific failures into a `ProviderError` with one of these codes. Raw provider messages may be kept only after redaction.

|Code|Meaning|Worker behaviour|
|---|---|---|
|`INVALID_KEY`|key rejected (401/403)|fail job, ask user to update key|
|`RATE_LIMITED`|short-term limit (429)|retry with exponential backoff and jitter; honour `Retry-After`|
|`QUOTA_EXHAUSTED`|daily or monthly allowance used|pause job (`paused_rate_limited`), set `resume_after` if known|
|`MODEL_NOT_FOUND`|model name invalid or retired|fail job, ask user to choose another model|
|`CONTEXT_TOO_LONG`|prompt too large|re-pack evidence smaller and retry once; then mark the step failed|
|`PROVIDER_UNAVAILABLE`|5xx or network failure|retry up to 3 times, then pause|
|`BAD_OUTPUT`|response not parseable as required|retry once with a stricter prompt; then mark the step failed|

### 8.3 Validation call

`validate()` must make the **cheapest possible real call** (for example a one-token generation or a list-models request) and return `ok`, or a normalized error. It must not run any user repository content.

## 9. API Endpoints

All routes require authentication. Responses never contain key material.

|Method and path|Purpose|Notes|
|---|---|---|
|`POST /api/credentials`|create a stored credential|validates first; returns summary|
|`GET /api/credentials`|list the user's credentials|summary only (id, provider, label, model, last4, last validated)|
|`PATCH /api/credentials/:id`|change label, model or base URL, or replace the key|re-validates if key or base URL changes|
|`DELETE /api/credentials/:id`|delete|removes ciphertext|
|`POST /api/credentials/:id/test`|re-run validation|rate limited|
|`GET /api/providers`|list supported providers and required fields|static metadata|
|`POST /api/jobs`|start an analysis|body references `credential_id`, or a session-only key to be stored as a job secret|
|`POST /api/jobs/:id/resume`|resume a paused job|optional new `credential_id`|
|`POST /api/jobs/:id/cancel`|cancel|deletes any job secret|
|`POST /api/jobs/estimate`|usage estimate before running|no model call|

## 10. Usage Estimate and Limits Handling

- E1. Before queueing, return an **estimate**: number of files to analyze, number of hotspots to process, expected number of model calls, and an approximate token range.
- E2. The estimate is computed from repository facts (file count, hotspot cap, evidence size caps) and a **calibration table** of average tokens per step that the maintainer updates from real logged runs. Mark all numbers clearly as estimates.
- E3. Enforce hard caps (configurable by environment variable): maximum repository size, maximum files analyzed, maximum hotspots, maximum evidence characters per claim, maximum model calls per job. Hitting a cap produces a partial but valid result and a visible "limited by cap" notice, never a crash.
- E4. Record actual usage per job (calls, input tokens, output tokens, retries, pauses) without storing prompts or keys. This data feeds the calibration table and the project report.

## 11. Frontend Requirements

- F1. A **Model Provider** settings page: list credentials, add, test, change model, delete.
- F2. The key input is a password-type field with autocomplete off. It is cleared after submit and never repopulated.
- F3. Provider choice shows only the fields that provider needs.
- F4. A visible "Use for this run only" option in the job start dialog.
- F5. Job page shows state, progress by step, and for `paused_rate_limited` a clear message with actions: **Resume**, **Switch credential**, **Cancel**.
- F6. The privacy notice from 6.6 is shown on first use of each credential.
- F7. Plain-language error messages mapped from the normalized codes, with no raw provider output.

## 12. Configuration (environment variables)

|Variable|Required|Purpose|
|---|---|---|
|`CREDENTIAL_ENCRYPTION_KEY`|yes|32 random bytes, base64; app refuses to start without it|
|`ALLOW_LOCAL_PROVIDERS`|no (default false)|allow `http://` and private addresses for Ollama in self-hosted mode|
|`JOB_SECRET_TTL_HOURS`|no (default 6)|session-only key lifetime|
|`MAX_REPO_SIZE_MB`, `MAX_FILES`, `MAX_HOTSPOTS`, `MAX_MODEL_CALLS_PER_JOB`|no|caps from section 10|
|`PROVIDER_TIMEOUT_MS`|no (default 60000)|per request timeout|

Provide `.env.example` with all names and empty values, and a `docker-compose.yml` that works with only these variables set.

## 13. Threat Model Summary

|Threat|Mitigation|
|---|---|
|Database leak exposes keys|AES-256-GCM, encryption key kept outside the database, AAD binding|
|Keys appear in logs or error reports|central redaction, no body logging on credential routes, log-capture test|
|One user reads another user's credential|ownership check on every route, AAD binding, tests for cross-user access|
|Server tricked into calling internal network (SSRF)|URL safety rules in 6.4|
|App used to test stolen keys|validation rate limits and lockout|
|Key lingers after the job in session-only mode|job secret deleted on final state or expiry, periodic cleanup|
|Malicious repository content tries to steal the key through the model|the key is never placed in any prompt; the model never sees credentials|
|Frontend script exposure of keys|keys never returned to the client; no browser storage|

## 14. Acceptance Criteria

An agent may mark this feature done only when all items pass automated tests where possible:

1. Adding a valid key creates a credential and returns a summary with no key material. Adding an invalid key stores nothing.
2. A database dump contains no plaintext key. Decrypting a ciphertext with the wrong `user_id` or `credential_id` fails.
3. The app does not start without a valid `CREDENTIAL_ENCRYPTION_KEY`.
4. A log-capture test with a fake key (for example `fake-key-1234567890`) never finds that value in logs, including during provider failures.
5. No API response in the test suite contains a stored key.
6. Session-only mode: the job secret exists while the job runs and is gone after completion, failure, cancellation, and after expiry.
7. Cross-user access attempts on every credential and job route return 404 or 403.
8. Base URLs pointing to loopback, private or link-local addresses are rejected in hosted mode, including via DNS names and redirects.
9. A simulated `RATE_LIMITED` is retried with backoff. A simulated `QUOTA_EXHAUSTED` pauses the job, and resuming continues from saved progress without repeating finished steps.
10. Each provider adapter passes the same shared contract test suite using mocked HTTP responses (no real keys in tests).
11. Estimate endpoint returns values without calling any model.
12. All hard caps in section 10 produce a partial result with a visible notice instead of an error.

## 15. Implementation Order (suggested tasks for the agent)

Do these in order, one pull request each, with tests:

1. **Crypto and redaction utilities**: AES-GCM helper with AAD, `redact()`, startup key check, plus tests (criteria 2, 3, 4).
2. **Database migrations**: `provider_credentials`, `job_secrets`, job table additions.
3. **Provider adapter interface and one adapter** (start with `openai_compatible`, since it also covers many hosted providers), plus the shared contract tests and normalized errors.
4. **Credential API routes** with auth and ownership checks, validation call, and rate limits (criteria 1, 5, 7).
5. **URL safety module** and its tests (criterion 8).
6. **Worker integration**: load and decrypt credentials in the worker, retry and backoff, pause and resume with saved progress (criterion 9).
7. **Session-only mode** with job secrets and cleanup (criterion 6).
8. **Remaining adapters**: `gemini`, `groq`, `openrouter`, `ollama`.
9. **Estimate endpoint and caps** (criteria 11, 12).
10. **Frontend**: settings page, job start dialog, paused-job UI, privacy notice.
11. **Docs**: self-hosting guide and a short "key security" page for the README.

## 16. Do Not Touch / Hard Rules for Agents

- Do not add any shared, default or hard-coded API key, even for testing. Tests use mocked HTTP and fake strings.
- Do not log, print, or snapshot a key at any point, including debug code you plan to remove.
- Do not store keys in the browser, in queue payloads, or in environment variables per user.
- Do not write custom cryptography.
- Do not change files outside the scope of the current task without asking.
- If a requirement is unclear or seems unsafe, stop and ask the maintainer.

## 17. Open Questions (maintainer to decide before the build)

1. Is the session-only job secret stored in PostgreSQL (simplest, as specified here) or in a separate in-memory store later?
2. Should a user be allowed one **default** credential used automatically for all jobs?
3. Which provider is the default recommended in onboarding copy (for the free path)?
4. Will the first hosted demo require login for all users, or allow limited anonymous runs on public repos?
5. What are the exact default values for the caps in section 10, after the first real measurement run?

## 18. Future Options (out of scope for MVP)

Key rotation tooling, envelope encryption with a managed secrets service, organization-shared credentials, per-credential spending alerts, and per-provider usage dashboards.