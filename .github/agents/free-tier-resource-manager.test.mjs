import test from "node:test";
import assert from "node:assert/strict";
import {
  applyFailure,
  canRun,
  configureProviderLimits,
  createResourceLedger,
  nextEligibleAt,
  recordUsage,
  redactResourceText,
  summarize,
  validateResourceLedger,
} from "./free-tier-resource-manager.mjs";

const now = Date.parse("2026-12-03T10:00:00.000Z");

test("creates and validates a versioned free-tier-only ledger", () => {
  const ledger = createResourceLedger({ now });
  assert.equal(ledger.schema_version, 1);
  assert.equal(ledger.policy, "free-tier-only");
  assert.deepEqual(ledger.providers, {});
  assert.equal(validateResourceLedger(ledger), true);
});

test("rejects unsupported schemas, paid policy, and malformed counters", () => {
  assert.throws(() => validateResourceLedger({ schema_version: 2, policy: "free-tier-only", updated_at: new Date(now).toISOString(), providers: {}, recent_call_ids: [] }), /schema/);
  const ledger = createResourceLedger({ now });
  ledger.policy = "paid-fallback";
  assert.throws(() => validateResourceLedger(ledger), /schema/);
  const bad = createResourceLedger({ now });
  bad.providers.gemini = {
    status: "available", model: null,
    usage: { daily: { period: "2026-12-03", calls: -1, input_tokens: 0, output_tokens: 0 }, monthly: { period: "2026-12", calls: 0, input_tokens: 0, output_tokens: 0 } },
    limits: { daily: null, monthly: null }, retry_after: null, last_failure: null, updated_at: new Date(now).toISOString(),
  };
  assert.throws(() => validateResourceLedger(bad), /non-negative/);
});

test("records provider usage in daily and monthly windows", () => {
  const first = recordUsage(createResourceLedger({ now }), {
    provider: "gemini", model: "gemini-flash", call_id: "call-1", input_tokens: 120, output_tokens: 40, at: now,
  });
  const record = first.ledger.providers.gemini;
  assert.equal(first.duplicate, false);
  assert.deepEqual(record.usage.daily, { period: "2026-12-03", calls: 1, input_tokens: 120, output_tokens: 40 });
  assert.deepEqual(record.usage.monthly, { period: "2026-12", calls: 1, input_tokens: 120, output_tokens: 40 });
});

test("deduplicates replayed call IDs without double-counting", () => {
  const first = recordUsage(createResourceLedger({ now }), { provider: "gemini", call_id: "same-call", input_tokens: 5, at: now });
  const second = recordUsage(first.ledger, { provider: "gemini", call_id: "same-call", input_tokens: 5, at: now });
  assert.equal(second.duplicate, true);
  assert.equal(second.ledger.providers.gemini.usage.daily.calls, 1);
  assert.equal(second.ledger.providers.gemini.usage.daily.input_tokens, 5);
});

test("rolls daily and monthly counters at UTC period boundaries", () => {
  const first = recordUsage(createResourceLedger({ now }), { provider: "gemini", call_id: "before", input_tokens: 9, at: now });
  const next = Date.parse("2027-01-01T00:01:00.000Z");
  const second = recordUsage(first.ledger, { provider: "gemini", call_id: "after", input_tokens: 2, at: next });
  assert.deepEqual(second.ledger.providers.gemini.usage.daily, { period: "2027-01-01", calls: 1, input_tokens: 2, output_tokens: 0 });
  assert.deepEqual(second.ledger.providers.gemini.usage.monthly, { period: "2027-01", calls: 1, input_tokens: 2, output_tokens: 0 });
});

test("configured daily limits stop work and expose the UTC reset", () => {
  let ledger = configureProviderLimits(createResourceLedger({ now }), { provider: "gemini", daily: { calls: 1 }, at: now });
  ledger = recordUsage(ledger, { provider: "gemini", call_id: "limited", at: now }).ledger;
  const decision = canRun(ledger, "gemini", { now });
  assert.equal(decision.eligible, false);
  assert.equal(decision.reason, "daily_limit_reached");
  assert.equal(decision.retry_after, "2026-12-04T00:00:00.000Z");
  assert.equal(nextEligibleAt(ledger, "gemini", { now }), decision.retry_after);
});

test("unknown provider limits are explicitly unknown and are not fabricated", () => {
  const result = canRun(createResourceLedger({ now }), "unknown-provider", { now });
  assert.equal(result.eligible, true);
  assert.equal(result.quota_known, false);
  assert.equal(result.reason, "no_observed_provider_record");
});

test("provider waits are isolated and expire at retry_after", () => {
  const retry = "2026-12-03T11:00:00.000Z";
  const ledger = applyFailure(createResourceLedger({ now }), { provider: "gemini", kind: "rate_limit", retry_after: retry, at: now });
  assert.equal(canRun(ledger, "gemini", { now }).eligible, false);
  assert.equal(canRun(ledger, "cloudflare-workers", { now }).eligible, true);
  assert.equal(canRun(ledger, "gemini", { now: Date.parse(retry) }).eligible, true);
});

test("daily and monthly quota failures require a reset time and block only that provider", () => {
  const retry = "2026-12-04T00:00:00.000Z";
  const ledger = applyFailure(createResourceLedger({ now }), { provider: "gemini", kind: "daily_quota", retry_after: retry, at: now });
  assert.equal(ledger.providers.gemini.status, "daily_quota");
  assert.equal(canRun(ledger, "gemini", { now }).reason, "provider_wait");
  assert.equal("message" in ledger.providers.gemini.last_failure, false);
  assert.throws(() => applyFailure(ledger, { provider: "gemini", kind: "monthly_quota", at: now }), /requires a retry_after/);
});

test("non-retryable provider failures fail closed", () => {
  const ledger = applyFailure(createResourceLedger({ now }), { provider: "gemini", kind: "provider_error", message: "bad request", at: now });
  assert.equal(canRun(ledger, "gemini", { now }).eligible, false);
  assert.equal(nextEligibleAt(ledger, "gemini", { now }), null);
});

test("rejects quota-wait states without a retry timestamp", () => {\n  const ledger = applyFailure(createResourceLedger({ now }), { provider: "gemini", kind: "daily_quota", retry_after: "2026-12-04T00:00:00.000Z", at: now });\n  ledger.providers.gemini.retry_after = null;\n  assert.throws(() => validateResourceLedger(ledger), /retry timestamp/);\n});\n\ntest("redacts common credential patterns and truncates diagnostic text", () => {
  const text = redactResourceText("api_key=secret-value Bearer abc.def.ghi AIza123456789012345678901234");
  assert.doesNotMatch(text, /secret-value|abc\.def\.ghi|AIza123/);
  assert.ok(redactResourceText("x".repeat(500)).length <= 300);
});

test("summary contains provider usage and no raw request fields", () => {
  const ledger = recordUsage(createResourceLedger({ now }), { provider: "gemini", model: "gemini-flash", call_id: "safe", input_tokens: 2, at: now }).ledger;
  const result = summarize(ledger, { now });
  assert.equal(result.providers.gemini.usage.daily.input_tokens, 2);
  assert.equal(result.providers.gemini.quota_known, false);
  assert.equal("api_key" in result.providers.gemini, false);
});

test("rejects invalid provider identifiers, usage amounts, and duplicate ledger IDs", () => {
  const ledger = createResourceLedger({ now });
  assert.throws(() => recordUsage(ledger, { provider: "Gemini", call_id: "x", at: now }), /provider/);
  assert.throws(() => recordUsage(ledger, { provider: "gemini", call_id: "x", input_tokens: -1, at: now }), /input_tokens/);
  const bad = createResourceLedger({ now });
  bad.recent_call_ids = ["x", "x"];
  assert.throws(() => validateResourceLedger(bad), /duplicates/);
});
