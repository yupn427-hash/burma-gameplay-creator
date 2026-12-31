import test from "node:test";
import assert from "node:assert/strict";
import { createResources, validateResourceLedger } from "./resource-ledger-state.mjs";
import { assertGeminiQuotaAvailable, recordGeminiUsage } from "./resource-ledger-quota.mjs";

const NOW = Date.parse("2026-12-03T02:00:00.000Z");

test("allows a request under the default Free Tier RPM, TPM and daily guardrails", () => {
  const resources = createResources({ now: NOW });
  const result = assertGeminiQuotaAvailable(resources, {
    estimatedInputTokens: 10_000,
    maxOutputTokens: 2_000,
    now: NOW,
  });
  assert.equal(result.allowed, true);
  assert.equal(result.estimated_total_tokens, 12_000);
  assert.equal(result.remaining_daily_requests, 449);
});

test("blocks the 16th request inside a rolling minute", () => {
  const resources = createResources({ now: NOW });
  for (let i = 0; i < 15; i++) {
    recordGeminiUsage(resources, {
      idempotencyKey: "rpm-" + i,
      inputTokens: 1,
      outputTokens: 1,
      now: NOW + i * 100,
    });
  }
  assert.throws(() => assertGeminiQuotaAvailable(resources, {
    estimatedInputTokens: 1,
    maxOutputTokens: 1,
    now: NOW + 1_500,
  }), /requests-per-minute/);
});

test("blocks a request that would exceed the rolling TPM budget", () => {
  const resources = createResources({ now: NOW });
  recordGeminiUsage(resources, {
    idempotencyKey: "large-call",
    inputTokens: 200_000,
    outputTokens: 30_000,
    now: NOW,
  });
  assert.throws(() => assertGeminiQuotaAvailable(resources, {
    estimatedInputTokens: 10_000,
    maxOutputTokens: 11_000,
    now: NOW + 1_000,
  }), /tokens-per-minute/);
});

test("blocks requests after the conservative daily cap", () => {
  const resources = createResources({ now: NOW });
  for (let i = 0; i < 450; i++) {
    recordGeminiUsage(resources, {
      idempotencyKey: "daily-" + i,
      inputTokens: 1,
      outputTokens: 1,
      now: NOW + i * 60_000,
    });
  }
  assert.throws(() => assertGeminiQuotaAvailable(resources, {
    estimatedInputTokens: 1,
    maxOutputTokens: 1,
    now: NOW + 450 * 60_000,
  }), /daily request budget/);
});

test("records actual usage once and ignores duplicate idempotency keys", () => {
  const resources = createResources({ now: NOW });
  const args = {
    idempotencyKey: "run-123-agent-research",
    inputTokens: 1234,
    outputTokens: 456,
    now: NOW,
  };
  assert.deepEqual(recordGeminiUsage(resources, args), {
    recorded: true, duplicate: false, total_tokens: 1690,
  });
  assert.deepEqual(recordGeminiUsage(resources, args), {
    recorded: false, duplicate: true,
  });
  assert.equal(resources.providers.gemini.usage.daily.calls, 1);
  assert.equal(resources.providers.gemini.usage.daily.tokens, 1690);
  assert.equal(resources.providers.gemini.usage.monthly.calls, 1);
  assert.equal(resources.events.length, 1);
  assert.equal(validateResourceLedger(resources), true);
});

test("resets daily usage at UTC midnight while preserving monthly totals", () => {
  const resources = createResources({ now: NOW });
  recordGeminiUsage(resources, {
    idempotencyKey: "before-midnight",
    inputTokens: 10,
    outputTokens: 5,
    now: Date.parse("2026-12-03T23:59:00.000Z"),
  });
  assert.equal(resources.providers.gemini.usage.daily.calls, 1);
  assertGeminiQuotaAvailable(resources, {
    estimatedInputTokens: 1,
    maxOutputTokens: 1,
    now: Date.parse("2026-12-04T00:01:00.000Z"),
  });
  assert.equal(resources.providers.gemini.usage.daily.calls, 0);
  assert.equal(resources.providers.gemini.usage.monthly.calls, 1);
});

test("rejects invalid token counts and never permits paid fallback", () => {
  const resources = createResources({ now: NOW });
  assert.throws(() => recordGeminiUsage(resources, {
    idempotencyKey: "bad", inputTokens: -1, outputTokens: 1, now: NOW,
  }), /non-negative safe integer/);
  resources.providers.gemini = {
    provider: "gemini", model: "gemini-3.5-flash-lite", tier: "paid", paid: true,
    usage: { daily: {}, monthly: {} },
  };
  assert.throws(() => assertGeminiQuotaAvailable(resources, {
    estimatedInputTokens: 1, maxOutputTokens: 1, now: NOW,
  }), /paid fallback is forbidden/);
});
