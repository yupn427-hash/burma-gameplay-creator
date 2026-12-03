import test from "node:test";
import assert from "node:assert/strict";
import {
  FREE_TIER_POLICY,
  MAX_EVENTS,
  applyFailure,
  assertNoPaidFallback,
  canRun,
  classifyFailure,
  createLedger,
  createProvider,
  ensureProvider,
  nextEligibleAt,
  recordUsage,
  redactResourceMessage,
  summarize,
  validateLedger
} from "./free-tier-resource-manager.mjs";

const NOW = Date.parse("2026-12-02T10:00:00.000Z");
const LIMITS = { daily_calls: 3, monthly_calls: 10, daily_tokens: 1000, monthly_tokens: 5000 };

function providerWith(overrides = {}) {
  return {
    ...createProvider({ provider: "gemini", model: "gemini-3.5-flash-lite", limits: LIMITS, now: NOW }),
    ...overrides,
  };
}

function ledgerWith(overrides = {}) {
  return { ...createLedger({ now: NOW }), providers: { gemini: providerWith() }, ...overrides };
}

test("creates a free-tier-only ledger and rejects a paid policy", () => {
  const ledger = createLedger({ now: NOW });
  assert.equal(ledger.schema_version, 1);
  assert.equal(ledger.policy, FREE_TIER_POLICY);
  assert.equal(ledger.updated_at, new Date(NOW).toISOString());
  assert.deepEqual(ledger.providers, {});
  assert.deepEqual(ledger.events, []);
  assert.throws(() => createLedger({ now: NOW, policy: "paid" }), /free-tier-only/);
});

test("creates provider windows at UTC daily and monthly boundaries", () => {
  const provider = providerWith();
  assert.equal(provider.tier, "free");
  assert.deepEqual(provider.limits, LIMITS);
  assert.equal(provider.usage.daily.window_start, new Date(NOW).toISOString());
  assert.equal(provider.usage.daily.resets_at, "2026-12-03T00:00:00.000Z");
  assert.equal(provider.usage.monthly.resets_at, "2027-01-01T00:00:00.000Z");
  assert.equal(provider.usage.daily.calls, 0);
  assert.equal(provider.usage.daily.tokens, 0);
});

test("records usage in daily and monthly windows without mutating the input", () => {
  const ledger = ledgerWith();
  const before = structuredClone(ledger);
  const next = recordUsage(ledger, {
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    calls: 2,
    inputTokens: 100,
    outputTokens: 50,
    at: NOW,
    idempotencyKey: "run-1:usage",
  });
  assert.equal(next.providers.gemini.usage.daily.calls, 2);
  assert.equal(next.providers.gemini.usage.daily.tokens, 150);
  assert.equal(next.providers.gemini.usage.monthly.calls, 2);
  assert.equal(next.providers.gemini.usage.monthly.tokens, 150);
  assert.equal(next.events.length, 1);
  assert.equal(next.events[0].type, "usage");
  assert.deepEqual(ledger, before);
});

test("replaying the same idempotency key does not double count", () => {
  const first = recordUsage(ledgerWith(), { calls: 1, inputTokens: 10, outputTokens: 5, at: NOW, idempotencyKey: "same" });
  const second = recordUsage(first, { calls: 1, inputTokens: 10, outputTokens: 5, at: NOW, idempotencyKey: "same" });
  assert.equal(second.providers.gemini.usage.daily.calls, 1);
  assert.equal(second.providers.gemini.usage.daily.tokens, 15);
  assert.equal(second.events.length, 1);
  const third = recordUsage(second, { calls: 1, inputTokens: 10, outputTokens: 5, at: NOW, idempotencyKey: "different" });
  assert.equal(third.providers.gemini.usage.daily.calls, 2);
  assert.equal(third.events.length, 2);
});

test("caps event history to keep the checkpoint bounded", () => {
  let ledger = ledgerWith();
  for (let i = 0; i < MAX_EVENTS + 5; i++) {
    ledger = recordUsage(ledger, { calls: 1, at: NOW, idempotencyKey: "event-" + i });
  }
  assert.equal(ledger.events.length, MAX_EVENTS);
  assert.equal(ledger.events.at(-1).idempotency_key, "event-" + (MAX_EVENTS + 4));
});

test("allows a run under all limits and reports remaining budget", () => {
  const result = canRun(ledgerWith(), { provider: "gemini", calls: 1, tokens: 100, at: NOW });
  assert.equal(result.allowed, true);
  assert.equal(result.reason, null);
  assert.equal(result.next_eligible_at, null);
  assert.deepEqual(result.remaining, { daily_calls: 3, monthly_calls: 10, daily_tokens: 1000, monthly_tokens: 5000 });
});

test("blocks when the daily call limit would be exceeded and schedules the daily reset", () => {
  const used = recordUsage(ledgerWith(), { calls: 3, at: NOW, idempotencyKey: "daily-calls" });
  const result = canRun(used, { provider: "gemini", calls: 1, at: NOW });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "daily-limit");
  assert.equal(result.next_eligible_at, "2026-12-03T00:00:00.000Z");
});

test("blocks when the monthly call limit would be exceeded and schedules the monthly reset", () => {
  const limits = { ...LIMITS, daily_calls: 100, monthly_calls: 2 };
  const ledger = ledgerWith({ providers: { gemini: providerWith({ limits }) } });
  const used = recordUsage(ledger, { calls: 2, at: NOW, idempotencyKey: "monthly-calls" });
  const result = canRun(used, { provider: "gemini", calls: 1, at: NOW });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, "monthly-limit");
  assert.equal(result.next_eligible_at, "2027-01-01T00:00:00.000Z");
});

test("blocks on daily and monthly token limits", () => {
  const dailyLimits = { ...LIMITS, daily_tokens: 100, monthly_tokens: 1000 };
  const dailyLedger = ledgerWith({ providers: { gemini: providerWith({ limits: dailyLimits }) } });
  const dailyUsed = recordUsage(dailyLedger, { calls: 1, inputTokens: 60, outputTokens: 50, at: NOW, idempotencyKey: "daily-tokens" });
  const daily = canRun(dailyUsed, { provider: "gemini", calls: 1, tokens: 1, at: NOW });
  assert.equal(daily.allowed, false);
  assert.equal(daily.reason, "daily-limit");

  const monthlyLimits = { ...LIMITS, daily_tokens: 1000, monthly_tokens: 100 };
  const monthlyLedger = ledgerWith({ providers: { gemini: providerWith({ limits: monthlyLimits }) } });
  const monthlyUsed = recordUsage(monthlyLedger, { calls: 1, inputTokens: 60, outputTokens: 50, at: NOW, idempotencyKey: "monthly-tokens" });
  const monthly = canRun(monthlyUsed, { provider: "gemini", calls: 1, tokens: 1, at: NOW });
  assert.equal(monthly.allowed, false);
  assert.equal(monthly.reason, "monthly-limit");
});

test("blocks during a quota wait and allows after the retry time", () => {
  const failure = classifyFailure({ provider: "gemini", status: 429, message: "rate limit", now: NOW, attemptCount: 1 });
  const ledger = applyFailure(ledgerWith(), { provider: "gemini", failure, at: NOW, idempotencyKey: "rate" });
  const blocked = canRun(ledger, { provider: "gemini", at: NOW });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.reason, "quota-wait");
  assert.equal(blocked.next_eligible_at, failure.retry_after);
  assert.equal(canRun(ledger, { provider: "gemini", at: Date.parse(failure.retry_after) + 1 }).allowed, true);
});

test("fails closed for missing providers and missing limits", () => {
  const empty = createLedger({ now: NOW });
  assert.deepEqual(canRun(empty, { provider: "gemini", at: NOW }), {
    allowed: false,
    reason: "provider-not-configured",
    next_eligible_at: null,
    remaining: null,
  });
  const noLimits = ledgerWith({ providers: { gemini: providerWith({ limits: null }) } });
  assert.deepEqual(canRun(noLimits, { provider: "gemini", at: NOW }), {
    allowed: false,
    reason: "provider-limits-missing",
    next_eligible_at: null,
    remaining: null,
  });
});

test("blocks provider errors until a successful usage record proves recovery", () => {
  const failure = classifyFailure({ provider: "gemini", status: 400, message: "bad request", now: NOW });
  assert.equal(failure.kind, "provider_error");
  const blockedLedger = applyFailure(ledgerWith(), { provider: "gemini", failure, at: NOW, idempotencyKey: "bad" });
  const blocked = canRun(blockedLedger, { provider: "gemini", at: NOW });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.reason, "provider-error-requires-review");
  assert.equal(blocked.next_eligible_at, null);
  const recovered = recordUsage(blockedLedger, { calls: 1, at: NOW, idempotencyKey: "recovered" });
  assert.equal(canRun(recovered, { provider: "gemini", at: NOW }).allowed, true);
});

test("classifies Gemini daily, monthly, rate-limit, transient, and provider failures", () => {
  assert.equal(classifyFailure({ status: 429, message: "Daily quota exceeded", now: NOW }).kind, "daily_quota");
  assert.equal(classifyFailure({ status: 429, message: "Monthly quota exceeded", now: NOW }).kind, "monthly_quota");
  assert.equal(classifyFailure({ status: 429, message: "rate limit", now: NOW }).kind, "rate_limit");
  assert.equal(classifyFailure({ status: 503, message: "service unavailable", now: NOW }).kind, "transient_error");
  assert.equal(classifyFailure({ status: 400, message: "bad request", now: NOW }).kind, "provider_error");
});

test("extends retry_after monotonically and redacts secrets", () => {
  const first = classifyFailure({ status: 429, message: "rate limit", now: NOW });
  let ledger = applyFailure(ledgerWith(), { failure: first, at: NOW, idempotencyKey: "first" });
  const firstRetry = ledger.providers.gemini.retry_after;
  const second = classifyFailure({
    status: 429,
    message: "Daily quota exceeded AIza1234567890123456789012345 api_key=secret",
    now: NOW + 1000,
  });
  ledger = applyFailure(ledger, { failure: second, at: NOW + 1000, idempotencyKey: "second" });
  assert.ok(Date.parse(ledger.providers.gemini.retry_after) >= Date.parse(firstRetry));
  assert.doesNotMatch(ledger.providers.gemini.last_error, /AIza|secret/);
  assert.match(ledger.providers.gemini.last_error, /REDACTED/);
});

test("redacts GitHub, Slack, OpenAI, and AWS token formats", () => {
  const tokens = [
    "ghp_abcdefghijklmnopqrstuvwxyz",
    "github_pat_abcdefghijklmnopqrstuvwxyz",
    "sk-abcdefghijklmnopqrstuvwxyz",
    "xoxb-abcdefghijklmnopqrstuvwxyz",
    "AKIAABCDEFGHIJKLMNOP",
  ];
  for (const token of tokens) assert.equal(redactResourceMessage(token), "[REDACTED]");
});

test("rejects unknown last_failure_kind values", () => {
  const ledger = ledgerWith();
  ledger.providers.gemini.last_failure_kind = "weird_unknown_kind";
  assert.throws(() => validateLedger(ledger), /not recognized/);
});

test("blocks a retryable failure kind that has no retry timestamp", () => {
  const ledger = ledgerWith();
  ledger.providers.gemini.last_failure_kind = "daily_quota";
  ledger.providers.gemini.retry_after = null;
  assert.equal(canRun(ledger, { provider: "gemini", at: NOW }).reason, "provider-error-requires-review");
});

test("supports a migrated legacy quota wait with a retry timestamp", () => {
  const ledger = ledgerWith();
  ledger.providers.gemini.last_failure_kind = "legacy_quota_wait";
  ledger.providers.gemini.retry_after = "2026-12-03T00:00:00.000Z";
  assert.equal(canRun(ledger, { provider: "gemini", at: NOW }).reason, "quota-wait");
});

test("replaying the same failure idempotency key does not duplicate the event", () => {
  const failure = classifyFailure({ status: 429, message: "rate limit", now: NOW });
  const first = applyFailure(ledgerWith(), { failure, at: NOW, idempotencyKey: "same-failure" });
  const second = applyFailure(first, { failure, at: NOW, idempotencyKey: "same-failure" });
  assert.equal(second.events.length, 1);
  assert.equal(second.providers.gemini.retry_after, first.providers.gemini.retry_after);
});

test("requires an explicit idempotency key for usage and failure events", () => {
  assert.throws(() => recordUsage(ledgerWith(), { calls: 1 }), /idempotencyKey/);
  assert.throws(() => applyFailure(ledgerWith(), { failure: { kind: "daily_quota" } }), /idempotencyKey/);
});

test("uses the daily or monthly reset when a failure has no retry_after", () => {
  const daily = applyFailure(ledgerWith(), { failure: { kind: "daily_quota", message: "daily" }, at: NOW, idempotencyKey: "d" });
  assert.equal(daily.providers.gemini.retry_after, "2026-12-03T00:00:00.000Z");
  const monthly = applyFailure(ledgerWith(), { failure: { kind: "monthly_quota", message: "monthly" }, at: NOW, idempotencyKey: "m" });
  assert.equal(monthly.providers.gemini.retry_after, "2027-01-01T00:00:00.000Z");
});

test("returns the next eligible time and null when allowed or blocked for review", () => {
  assert.equal(nextEligibleAt(ledgerWith(), { provider: "gemini", at: NOW }), null);
  const daily = applyFailure(ledgerWith(), { failure: { kind: "daily_quota", message: "daily" }, at: NOW, idempotencyKey: "d" });
  assert.equal(nextEligibleAt(daily, { provider: "gemini", at: NOW }), "2026-12-03T00:00:00.000Z");
  const blocked = applyFailure(ledgerWith(), { failure: { kind: "provider_error", message: "bad" }, at: NOW, idempotencyKey: "p" });
  assert.equal(nextEligibleAt(blocked, { provider: "gemini", at: NOW }), null);
});

test("summarizes provider eligibility, usage, and remaining budget", () => {
  const ledger = recordUsage(ledgerWith(), { calls: 1, inputTokens: 100, outputTokens: 50, at: NOW, idempotencyKey: "u" });
  const summary = summarize(ledger, { at: NOW });
  assert.equal(summary.policy, "free-tier-only");
  assert.equal(summary.event_count, 1);
  assert.equal(summary.providers.length, 1);
  assert.equal(summary.providers[0].provider, "gemini");
  assert.equal(summary.providers[0].allowed, true);
  assert.equal(summary.providers[0].remaining.daily_calls, 2);
  assert.equal(summary.providers[0].remaining.daily_tokens, 850);
});

test("summary reports blocked provider errors", () => {
  const ledger = applyFailure(ledgerWith(), { failure: { kind: "provider_error", message: "bad" }, at: NOW, idempotencyKey: "p" });
  const summary = summarize(ledger, { at: NOW });
  assert.equal(summary.providers[0].allowed, false);
  assert.equal(summary.providers[0].reason, "provider-error-requires-review");
});

test("rolls daily and monthly windows at their UTC resets", () => {
  const used = recordUsage(ledgerWith(), { calls: 3, at: NOW, idempotencyKey: "daily" });
  assert.equal(canRun(used, { provider: "gemini", calls: 1, at: Date.parse("2026-12-03T00:00:00.001Z") }).allowed, true);
  assert.equal(used.providers.gemini.usage.daily.calls, 3);
  assert.equal(canRun(used, { provider: "gemini", calls: 1, at: Date.parse("2027-01-01T00:00:00.001Z") }).allowed, true);
});

test("treats unknown failure kinds as a provider error requiring review", () => {
  const ledger = applyFailure(ledgerWith(), { failure: { kind: "weird", message: "unexpected" }, at: NOW, idempotencyKey: "w" });
  assert.equal(ledger.providers.gemini.last_failure_kind, "provider_error");
  assert.equal(canRun(ledger, { provider: "gemini", at: NOW }).reason, "provider-error-requires-review");
});

test("binds usage to the configured model", () => {
  const updated = recordUsage(ledgerWith(), { model: "gemini-3.5-flash-lite", calls: 1, at: NOW, idempotencyKey: "m" });
  assert.equal(updated.providers.gemini.model, "gemini-3.5-flash-lite");
  assert.throws(() => recordUsage(updated, { model: "different", calls: 1, at: NOW, idempotencyKey: "m2" }), /Model mismatch/);
});

test("ensures a provider without overwriting an existing one", () => {
  const added = ensureProvider(createLedger({ now: NOW }), "gemini", { model: "m", limits: LIMITS, now: NOW });
  assert.equal(added.providers.gemini.model, "m");
  const same = ensureProvider(added, "gemini", { model: "other", limits: null, now: NOW });
  assert.equal(same.providers.gemini.model, "m");
  assert.deepEqual(same.providers.gemini.limits, LIMITS);
});

test("rejects malformed ledgers", () => {
  const valid = ledgerWith();
  const cases = [
    null,
    { ...valid, schema_version: 2 },
    { ...valid, policy: "paid" },
    { ...valid, providers: null },
    { ...valid, events: null },
    { ...valid, providers: { gemini: { ...valid.providers.gemini, tier: "paid" } } },
    { ...valid, providers: { gemini: { ...valid.providers.gemini, limits: { daily_calls: -1 } } } },
    {
      ...valid,
      providers: {
        gemini: {
          ...valid.providers.gemini,
          usage: {
            ...valid.providers.gemini.usage,
            daily: { calls: -1, tokens: 0, window_start: valid.updated_at, resets_at: "2026-12-03T00:00:00.000Z" },
          },
        },
      },
    },
    { ...valid, events: [{ idempotency_key: "", type: "usage", provider: "gemini", calls: 1, at: valid.updated_at }] },
    { ...valid, events: new Array(MAX_EVENTS + 1).fill({ idempotency_key: "x", type: "usage", provider: "gemini", calls: 1, at: valid.updated_at }) },
  ];
  for (const ledger of cases) assert.throws(() => validateLedger(ledger), /Invalid resource ledger|must be|required|free-tier-only|too many events/);
});

test("rejects paid policies, paid tiers, and paid fallback flags", () => {
  const valid = ledgerWith();
  assert.equal(assertNoPaidFallback(valid), true);
  assert.throws(() => assertNoPaidFallback({ ...valid, policy: "paid" }), /free-tier-only/);
  assert.throws(() => assertNoPaidFallback({ ...valid, providers: { gemini: { ...valid.providers.gemini, tier: "paid" } } }), /free tier/);
  assert.throws(() => assertNoPaidFallback({ ...valid, providers: { gemini: { ...valid.providers.gemini, paid: true } } }), /free tier/);
});

test("rejects invalid usage and failure inputs", () => {
  const ledger = ledgerWith();
  assert.throws(() => recordUsage(ledger, { calls: 0 }), /positive integer/);
  assert.throws(() => recordUsage(ledger, { inputTokens: -1 }), /non-negative integer/);
  assert.throws(() => recordUsage(ledger, { calls: Number.MAX_SAFE_INTEGER + 1, idempotencyKey: "unsafe-calls" }), /positive integer/);
  assert.throws(() => recordUsage(ledger, { inputTokens: Number.MAX_SAFE_INTEGER + 1, idempotencyKey: "unsafe-tokens" }), /non-negative integer/);
  assert.throws(() => recordUsage(ledger, { provider: "missing" }), /Provider not configured/);
  assert.throws(() => recordUsage(ledger, { model: "other", idempotencyKey: "model-mismatch" }), /Model mismatch/);
  assert.throws(() => applyFailure(ledger, { failure: null }), /failure must be an object/);
  assert.throws(() => applyFailure(ledger, { failure: { kind: "daily_quota", retry_after: "not-a-date" }, idempotencyKey: "bad-retry" }), /Invalid failure.retry_after/);
  assert.throws(() => canRun(ledger, { calls: 0 }), /positive integer/);
});

test("rejects combined token and accumulated usage integer overflow", () => {
  const ledger = ledgerWith();
  assert.throws(() => recordUsage(ledger, {
    inputTokens: Number.MAX_SAFE_INTEGER,
    outputTokens: 1,
    at: NOW,
    idempotencyKey: "combined-overflow",
  }), /Combined token usage exceeds the safe integer range/);

  const saturated = ledgerWith();
  saturated.providers.gemini.usage.daily.calls = Number.MAX_SAFE_INTEGER;
  saturated.providers.gemini.usage.monthly.calls = Number.MAX_SAFE_INTEGER;
  assert.throws(() => recordUsage(saturated, {
    calls: 1,
    at: NOW,
    idempotencyKey: "counter-overflow",
  }), /Daily call usage exceeds the safe integer range/);
});

test("updates ledger timestamp when adding a provider but not when preserving one", () => {
  const initial = createLedger({ now: NOW });
  const addedAt = NOW + 5000;
  const added = ensureProvider(initial, "gemini", { model: "m", limits: LIMITS, now: addedAt });
  assert.equal(added.updated_at, new Date(addedAt).toISOString());
  const preserved = ensureProvider(added, "gemini", { model: "other", limits: null, now: addedAt + 5000 });
  assert.equal(preserved.updated_at, added.updated_at);
  assert.equal(preserved.providers.gemini.model, "m");
});

test("rejects invalid retry attempt counts and retry delays", () => {
  assert.throws(() => classifyFailure({ status: 429, message: "rate limit", now: NOW, attemptCount: Number.NaN }), /attemptCount/);
  assert.throws(() => classifyFailure({ status: 429, message: "rate limit", now: NOW, retryDelaySeconds: Number.NaN }), /retryDelaySeconds/);
  assert.throws(() => classifyFailure({ status: 429, message: "rate limit", now: NOW, retryDelaySeconds: -1 }), /retryDelaySeconds/);
});

test("rejects malformed provider identifiers and inherited object keys", () => {
  assert.throws(() => createProvider({ provider: "__proto__", model: "m", limits: LIMITS, now: NOW }), /lowercase provider identifier/);
  assert.throws(() => ensureProvider(createLedger({ now: NOW }), "__proto__", { model: "m", limits: LIMITS, now: NOW }), /lowercase provider identifier/);
  assert.throws(() => recordUsage(ledgerWith(), { provider: "__proto__", idempotencyKey: "bad-provider" }), /lowercase provider identifier/);
  assert.throws(() => applyFailure(ledgerWith(), { provider: "__proto__", failure: { kind: "provider_error" }, idempotencyKey: "bad-failure" }), /lowercase provider identifier/);
  assert.throws(() => canRun(ledgerWith(), { provider: "__proto__", at: NOW }), /lowercase provider identifier/);
  assert.equal(canRun(ledgerWith(), { provider: "unknown", at: NOW }).reason, "provider-not-configured");
});

test("rejects idempotency keys reused with conflicting event payloads", () => {
  const first = recordUsage(ledgerWith(), { calls: 1, inputTokens: 10, outputTokens: 5, at: NOW, idempotencyKey: "same-key" });
  assert.throws(() => recordUsage(first, { calls: 2, inputTokens: 10, outputTokens: 5, at: NOW, idempotencyKey: "same-key" }), /different resource event/);
  const failure = applyFailure(ledgerWith(), { failure: { kind: "daily_quota", message: "daily" }, at: NOW, idempotencyKey: "failure-key" });
  assert.throws(() => applyFailure(failure, { failure: { kind: "provider_error", message: "bad" }, at: NOW, idempotencyKey: "failure-key" }), /different resource event/);
});

test("rejects duplicate idempotency keys in a persisted ledger", () => {
  const ledger = recordUsage(ledgerWith(), { calls: 1, at: NOW, idempotencyKey: "duplicate" });
  ledger.events.push(structuredClone(ledger.events[0]));
  assert.throws(() => validateLedger(ledger), /duplicate event idempotency key/);
});
