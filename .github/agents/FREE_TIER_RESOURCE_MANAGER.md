# Free-Tier Resource Manager

## Purpose

Provide one deterministic, auditable resource policy for the autonomous agent organization. The manager must help the team use legitimate free tiers efficiently without treating provider quotas as unlimited, bypassing limits, or silently falling back to paid services.

This document defines the initial contract. It does not enable dispatch gating, change provider configuration, or grant new workflow permissions.

## Non-negotiable invariants

1. **Free-tier only:** no paid API, plan, hosting, model, or infrastructure fallback unless the owner explicitly authorizes the spend.
2. **No quota circumvention:** never rotate identities, keys, accounts, regions, or projects to evade provider limits or terms.
3. **Unknown is not zero and not unlimited:** if a provider does not expose a limit or usage value, report it as unknown. Do not fabricate estimates as observed usage.
4. **Fail closed on invalid state:** malformed or untrusted resource state must never authorize extra work. Preserve the existing per-run AgentBudget as an independent cap.
5. **Durable resume:** persist quota waits and usage checkpoints before ending a run. A wait must not consume an implementation attempt.
6. **Bounded work:** retain per-run call, output-token, elapsed-time, concurrency, and retry limits. The resource ledger supplements rather than replaces those limits.
7. **Idempotency:** replaying the same provider call event must not double-count usage.
8. **Secret minimization:** never store API keys, authorization headers, prompts, raw request/response bodies, or user data in the ledger, logs, issue comments, or PR descriptions.
9. **Provider separation:** record provider and model explicitly. A failure from one provider must not incorrectly block another provider.
10. **Evidence over assumptions:** distinguish observed usage, configured limits, provider-reported reset times, and unknown values.

## Initial scope

The first implementation is intentionally local and deterministic:

- A versioned, provider-neutral JSON ledger.
- Pure functions to validate the ledger, configure known free-tier limits, record usage, classify normalized failures, decide eligibility, calculate the next eligible time, and produce a redacted summary.
- A persistence helper that stores the ledger inside the existing versioned agent state and atomically replaces the state file.
- Backward-compatible migration from the existing `state.quota` Gemini wait fields.
- Unit tests using injected clocks and synthetic provider responses only.

The initial implementation does **not** make network requests, inspect billing accounts, change provider settings, alter GitHub Actions workflows, or dispatch agents.

## Provider model

Each provider entry may contain:

- `status`: `unknown`, `available`, `rate_limited`, `daily_quota`, `monthly_quota`, or `blocked`.
- `model`: the last observed model identifier, if known.
- `usage.daily` and `usage.monthly`: observed calls and token counters with UTC period keys.
- `limits.daily` and `limits.monthly`: optional configured free-tier limits. A missing limit is unknown, not unlimited.
- `retry_after`: provider-supplied or policy-derived ISO timestamp, if known.
- `last_failure`: normalized, redacted failure metadata only.
- `updated_at`: last ledger update time.

Provider identifiers are stable lowercase slugs (for example, `gemini`, `github-actions`, `cloudflare-workers`, and `supabase`). Only providers with a documented, testable source of usage/limit data should be integrated.

## Usage accounting

- Capture provider-reported input/output token usage when available.
- Capture request counts for every successfully observed provider call.
- Use UTC day and month keys for deterministic reset boundaries unless a provider supplies an authoritative reset timestamp.
- Mark unsupported or unavailable metrics as unknown; do not infer actual token usage from reserved token budgets.
- Keep a bounded set of recent call IDs for idempotent replay protection.
- Do not treat GitHub Actions minutes, Cloudflare requests, Supabase database/storage, and model tokens as interchangeable units.

## Eligibility policy

A provider may run only when:
- the ledger is valid;
- no active provider-specific retry/quota wait blocks it;
- configured free-tier limits are not exhausted; and
- the existing per-run AgentBudget and workflow safety gates also allow the work.

If usage or limits are unknown, the manager must explicitly report that uncertainty. Until a provider adapter supplies trustworthy telemetry, existing bounded run budgets remain in force; unknown data must never be presented as remaining quota.

Malformed ledger data must block resource-manager authorization and require repair/reconciliation rather than silently resetting usage.

## Failure policy

Normalize failures into:
- `daily_quota`
- `monthly_quota`
- `rate_limit`
- `transient_error`
- `provider_error`

Daily/monthly quota waits resume at the next known reset or conservative policy time. Rate limits and transient failures use bounded backoff. Non-retryable provider errors remain blocked for owner/maintainer diagnosis. No failure class may trigger paid fallback.

## Persistence and trust

The canonical resource ledger is `state.resources` inside the existing issue-backed queue checkpoint envelope. The repository state file is the reviewed seed/default. Checkpoint comments must be authenticated as bot-authored before their contents can influence scheduling. The ledger must not create a second independent source of truth.

Writes must be atomic. The current single-dispatcher concurrency policy remains the writer coordination mechanism; atomic rename alone is not a multi-writer lock.

Until the checkpoint-trust hardening in the relevant security PR is merged and verified, the ledger must not be used as an authorization signal by a privileged workflow.

## Phased delivery

### Phase A — Contract and local data model
- A1: this contract.
- A2: pure provider-neutral ledger and unit tests.
- A3: state migration, persistence helpers, and round-trip/atomic-write tests.

### Phase B — Agent-side observations
- Capture actual provider usage metadata where returned.
- Convert provider failures to normalized ledger events.
- Reconcile idempotently into the durable checkpoint.
- Preserve existing task retry semantics.

### Phase C — Dispatcher preflight
- Add a read-only eligibility preflight before claiming/dispatching a task.
- If blocked, persist a summary and exit successfully without consuming an implementation attempt.
- This phase changes a privileged workflow and requires a separate owner-approved PR and security review.

### Phase D — Optional adapters and optimization
- Add read-only usage/limit adapters for GitHub Actions, Cloudflare Workers, and Supabase only where official, testable telemetry exists.
- Add adaptive scheduling and richer observability only after the core ledger is trusted.

## Acceptance criteria

- The ledger has a versioned schema and rejects malformed or unsupported versions.
- Usage events are idempotent and period counters roll over deterministically in UTC.
- Configured limits and active retry windows correctly affect eligibility.
- Unknown provider limits are reported as unknown, never as invented remaining quota.
- Normalized failures are provider-scoped and never cause paid fallback.
- Secret-like values and raw prompts/responses are not persisted.
- Legacy `state.quota` checkpoints migrate without losing an active Gemini wait.
- State writes are atomic and round-trip correctly.
- Unit tests use fake clocks and no real provider/network calls.
- No production setting, secret, credential, database data, workflow permission, merge, or deployment is changed by Phase A.
