# Free-Tier Resource Manager — Phase A Contract

Status: **Phase A only.** This document defines the contract and the pure/persistence foundations. It does not change the dispatcher, workflows, provider calls, production settings, secrets, or billing.

## 1. Purpose

The Free-Tier Resource Manager gives the autonomous organization one durable, provider-agnostic place to answer:

- What free-tier resources are available?
- What has already been used in the current daily and monthly windows?
- Is a run allowed to start now?
- When will the next run be allowed?
- Why was a run deferred or blocked?
- Did the system ever fall back to a paid service?

The manager must fail closed. A missing limit, malformed ledger, unknown provider, or non-free policy must prevent a run rather than guess.

## 2. Relationship to existing components

| Component | Current role | Phase A relationship |
|---|---|---|
| `.github/agents/quota-policy.mjs` | Classifies Gemini daily/monthly/rate/transient/provider failures | Reused by the pure ledger for Gemini classification |
| `.github/agents/agent-budget.mjs` | Per-run call/token/wall-clock budget | Unchanged; the ledger adds cross-run daily/monthly accounting |
| `.github/agents/reconcile-agent-queue.mjs` | Applies task-level quota deferral and retry | Unchanged in Phase A; Phase B will reconcile ledger usage/failure |
| `.github/agents/state.json` | Versioned organization checkpoint, including `quota` | Phase A adds `resources` while preserving `quota` |
| `.github/agents/discovery-snapshot.mjs` | Reports `quota_wait` from `state.quota.retry_after` | Unchanged in Phase A; Phase C will report ledger summaries |
| `.github/workflows/autonomous-agent-queue.yml` | Restores and persists the queue/state checkpoint on issue #78 | Unchanged in Phase A; Phase C will add a preflight gate |
| `.github/workflows/ai-agent-team.yml` | Runs the Gemini agents and reports failures | Unchanged in Phase A; Phase B will capture actual usage |

## 3. Architecture

```
Provider response / failure
        |
        v
classifyFailure()  (pure, Gemini-aware)
        |
        v
recordUsage() / applyFailure()  (pure ledger transitions)
        |
        v
state.resources  (validated, migrated, atomically persisted)
        |
        +--> canRun() / nextEligibleAt() / summarize()
        |
        +--> Phase C dispatcher preflight (not in Phase A)
```

Phase A contains three layers:

1. **Contract** — this document: schema, invariants, security rules, non-goals, acceptance criteria.
2. **Pure core** — `free-tier-resource-manager.mjs`: no network, no filesystem, injected clock, immutable transitions.
3. **Persistence** — `resource-ledger-state.mjs`: validation, migration from legacy `state.quota`, atomic writes, round-trip loading.

Phase A deliberately stops before any workflow or provider integration.

## 4. Canonical data model

The ledger is stored at `state.resources` inside the existing issue #78 checkpoint envelope. The envelope shape is unchanged:

```json
{
  "schema_version": 1,
  "queue": { "...": "existing task queue" },
  "state": { "...": "existing organization state, including resources" }
}
```

### 4.1 Ledger

```json
{
  "schema_version": 1,
  "policy": "free-tier-only",
  "updated_at": "2026-12-02T10:22:00.000Z",
  "providers": {
    "gemini": {
      "provider": "gemini",
      "model": "gemini-3.5-flash-lite",
      "tier": "free",
      "limits": {
        "daily_calls": 200,
        "monthly_calls": 1000,
        "daily_tokens": 1000000,
        "monthly_tokens": 10000000
      },
      "usage": {
        "daily": {
          "calls": 0,
          "tokens": 0,
          "window_start": "2026-12-02T10:22:00.000Z",
          "resets_at": "2026-12-03T00:00:00.000Z"
        },
        "monthly": {
          "calls": 0,
          "tokens": 0,
          "window_start": "2026-12-02T10:22:00.000Z",
          "resets_at": "2027-01-01T00:00:00.000Z"
        }
      },
      "retry_after": null,
      "last_error": null,
      "last_failure_kind": null,
      "updated_at": "2026-12-02T10:22:00.000Z"
    }
  },
  "events": []
}
```

`limits` may be `null` while limits are not yet configured. A provider with `limits: null` is **not runnable**; `canRun()` returns `provider-limits-missing`.

Limits are owner-configured values. They are not hard-coded from an assumed provider plan. Provider plans and limits change, so the ledger must be updated deliberately.

### 4.2 Provider entry

| Field | Type | Meaning |
|---|---|---|
| `provider` | string | Stable provider id, for example `gemini` |
| `model` | string | Model id used for the calls |
| `tier` | `"free"` | Only free-tier providers are allowed |
| `limits` | object or null | Daily/monthly call and token limits |
| `usage.daily` | object | Calls, tokens, window start, next reset |
| `usage.monthly` | object | Calls, tokens, window start, next reset |
| `retry_after` | ISO string or null | Earliest automatic retry time |
| `last_error` | string or null | Redacted, truncated failure message |
| `last_failure_kind` | string or null | Last classified failure kind |
| `updated_at` | ISO string | Last provider update |

`last_failure_kind` is restricted to `daily_quota`, `monthly_quota`, `rate_limit`, `transient_error`, `provider_error`, or `legacy_quota_wait`. Unknown non-null values are rejected during validation. A failure kind with no `retry_after` is treated as requiring review and does not authorize a run.

### 4.3 Event entry

```json
{
  "idempotency_key": "run-123:gemini:usage:1",
  "type": "usage",
  "provider": "gemini",
  "model": "gemini-3.5-flash-lite",
  "calls": 1,
  "input_tokens": 1200,
  "output_tokens": 800,
  "at": "2026-12-02T10:23:00.000Z",
  "failure_kind": null
}
```

Events are capped so the durable checkpoint stays under the workflow's 50 KB input limit.

## 5. Invariants

1. **Free-tier only.** `policy` must be `"free-tier-only"`. Every provider `tier` must be `"free"`. A paid tier, paid provider, or paid-fallback flag is rejected.
2. **No paid fallback.** No transition may introduce a paid provider, paid model, or paid retry path. The module exposes an explicit assertion for this invariant.
3. **Fail closed.** Missing limits, missing providers, malformed ledgers, invalid timestamps, and unknown failure kinds must prevent a run.
4. **Explicit limits.** Limits are required before `canRun()` can allow work. `limits: null` means "not configured", not "unlimited".
5. **UTC windows.** Daily resets at the next UTC midnight. Monthly resets at the first day of the next UTC month.
6. **Monotonic retry.** `retry_after` never moves backwards. A new failure may extend it; a successful usage record may clear an expired retry.
7. **Idempotency.** Usage and failure events require an explicit idempotency key. Replaying the same key must not double-count usage or duplicate an event.
8. **Pure core.** The ledger module performs no network calls, reads no environment secrets, and accepts an injected clock.
9. **Validate before persist.** Persistence validates the full ledger before writing.
10. **Atomic persistence.** Writes go to an exclusive temporary file, are fsynced, and are renamed into place. Temporary files are cleaned up on failure.
11. **Restrictive file mode.** Persisted state is written with mode `0o600`.
12. **Checkpoint budget.** The serialized state must remain under 50 KB. Event history is capped. Oversized state files are rejected on read as well as write.
13. **Redaction.** Error messages are truncated and stripped of common secret patterns before storage, including Gemini, GitHub, Slack, OpenAI, and AWS token formats.
14. **Legacy compatibility.** Existing `state.quota` remains readable. Migration adds `state.resources`; it does not delete legacy fields.
15. **One durable write path.** The issue #78 checkpoint remains the durable source. `state.resources` rides inside the existing `state` object; no second competing ledger is introduced.

Provider-supplied retry times may be later than the UTC accounting window. The ledger keeps them as independent guards: usage counters reset at UTC boundaries, while `retry_after` remains the earliest provider-safe retry.

## 6. Security requirements

- The ledger is security-sensitive: forged usage or reset data could disable the team or cause runaway spending. Checkpoints must only be accepted from the trusted bot author. This depends on the reconciliation-trust work in PR #194.
- Never store API keys, bearer tokens, prompts, user data, or full provider responses in the ledger.
- Redact common secret patterns from failure messages before persisting, including Gemini, GitHub, Slack, OpenAI, and AWS token formats.
- Usage and failure events require an explicit idempotency key; do not rely on event-count-derived defaults.
- The queue restore path must call `migrateState()` and `validateState()` before using checkpoint state. Phase A does not change the workflow; that integration belongs to Phase B/C.
- Fail closed on malformed or unexpected ledger shapes.
- Do not trust client-supplied provider, model, tier, or limit values without validation.
- Limit changes are owner-review changes. The manager must not silently raise its own limits.
- No paid provider may be selected automatically, even if a free provider is exhausted.

## 7. Non-goals for Phase A

- No dispatcher or workflow changes.
- No provider API calls.
- No model switching.
- No paid services, paid fallback, or billing changes.
- No GitHub Actions, Cloudflare, or Supabase adapters yet.
- No automatic limit discovery from provider responses.
- No change to task-level retry behavior in `reconcile-agent-queue.mjs`.
- No change to `agent-budget.mjs`.
- No merge, deploy, production setting, secret, credential, database, or billing change.

## 8. Acceptance criteria

Phase A is complete when:

1. This contract document exists and defines architecture, schema, invariants, security, non-goals, and acceptance criteria.
2. `free-tier-resource-manager.mjs` implements ledger creation, usage recording, failure classification, run eligibility, reset scheduling, and summaries as pure functions with an injected clock.
3. The pure module has tests for daily quota, monthly quota, rate limit, transient failure, idempotency, malformed data, and the no-paid-fallback invariant.
4. `resource-ledger-state.mjs` implements validated, atomic persistence and migration from legacy `state.quota`.
5. Persistence tests cover migration, malformed state, missing fields, atomic writes, and round-trip persistence.
6. `state.json` contains a valid `state.resources` ledger and preserves legacy `state.quota`.
7. All relevant tests pass locally and the exact PR head passes CI.
8. No production settings, secrets, credentials, database data, deployment, or billing are changed.
9. No PR is merged and no deployment is performed.

## 9. Migration and rollback

Migration is additive:

1. If `state.resources` exists, validate it and leave it unchanged.
2. If it is missing, create an empty free-tier ledger and, when legacy `state.quota` has a `retry_after` or `last_error`, copy those into a `gemini` provider entry with `limits: null`.
3. Preserve `state.quota` unchanged for legacy readers.
4. A non-free legacy policy is rejected rather than silently converted.
5. The queue restore path must call `migrateState()` and `validateState()` before using checkpoint state. Phase A does not change the workflow; that is a separate Phase B/C change.

Rollback is safe: readers may ignore `state.resources` and continue using `state.quota`. No destructive migration is performed.

## 10. Testing strategy

- Unit tests use Node's built-in test runner and an injected fixed clock.
- No test performs a network request or uses a real API key.
- Tests cover happy paths, boundary resets, exhausted limits, retry windows, idempotent replay, malformed ledgers, redaction, no-paid-fallback rejection, atomic writes, and round-trip persistence.
- The full `.github/agents/*.test.mjs` suite is run to catch regressions.

## 11. Phase B and Phase C follow-ups (not implemented here)

- **Phase B:** capture actual Gemini `usageMetadata`; publish bot-authored usage/failure checkpoints; reconcile them into `state.resources`.
- **Phase C:** add a dispatcher preflight that calls `canRun()` before claiming a task; skip cleanly when not eligible; extend discovery reporting. Workflow changes require a separate owner-approved PR.
- **Phase D:** add read-only GitHub Actions/Cloudflare/Supabase adapters, adaptive next-eligible reporting, and additional security hardening.

## 12. References

- Issue #78: free-tier-only, quota-aware, resumable autonomous organization requirements.
- `.github/agents/PROJECT.md`: operating principles, including free-tier research and no paid spend.
- `.github/agents/ROADMAP.md`: Stage 3 quota and recovery requirements.
- `.github/agents/state.json`: current checkpoint and legacy `quota` shape.
- `.github/agents/quota-policy.mjs`: Gemini failure classification.
- `.github/agents/agent-budget.mjs`: per-run budget.
- `.github/agents/reconcile-agent-queue.mjs`: task-level quota reconciliation.
