import test from "node:test";
import assert from "node:assert/strict";
import { calculateExponentialBackoffMs, classifyGeminiFailure, parseAgentFailureCheckpoint, parseGeminiRetryDelay } from "./quota-policy.mjs";

const now = Date.parse("2026-12-02T00:00:00.000Z");

test("daily quota defers for 24 hours without consuming provider reset details", () => {
  const result = classifyGeminiFailure({ status: 429, message: "Daily quota exceeded", now });
  assert.equal(result.kind, "daily_quota");
  assert.equal(Date.parse(result.retry_after), now + 24 * 3600_000);
});

test("monthly quota defers for 30 days and never recommends a paid fallback", () => {
  const result = classifyGeminiFailure({ status: 429, message: "Monthly limit reached", now });
  assert.equal(result.kind, "monthly_quota");
  assert.equal(Date.parse(result.retry_after), now + 30 * 24 * 3600_000);
});

test("transient rate limits honor provider retry delay", () => {
  const result = classifyGeminiFailure({ status: 429, code: "RESOURCE_EXHAUSTED", message: "Too many requests", retryDelaySeconds: 90, now });
  assert.equal(result.kind, "rate_limit");
  assert.equal(Date.parse(result.retry_after), now + 90_000);
});

test("server errors use bounded exponential backoff", () => {
  const result = classifyGeminiFailure({ status: 503, message: "Service unavailable", attemptCount: 4, now });
  assert.equal(result.kind, "transient_error");
  assert.equal(Date.parse(result.retry_after), now + 8 * 60_000);
});

test("network transport failures use bounded retry instead of blocking the task", () => {
  for (const message of ["fetch failed", "ECONNRESET: socket hang up", "network timeout"]) {
    const result = classifyGeminiFailure({ status: 0, message, attemptCount: 3, now });
    assert.equal(result.kind, "transient_error");
    assert.equal(Date.parse(result.retry_after), now + 4 * 60_000);
  }
});

test("HTTP-success malformed model output is classified separately and is not retried", () => {
  const result = classifyGeminiFailure({
    status: 200,
    code: "MALFORMED_RESPONSE",
    message: "Goal planner returned malformed JSON (HTTP 200).",
    now,
  });
  assert.equal(result.kind, "invalid_model_response");
  assert.equal(result.provider_status, 200);
  assert.equal(result.retry_after, null);
});

test("agent output contract failures receive a bounded retry instead of a permanent provider block", () => {
  const messages = [
    "Developer returned no changes or exceeded the 5-file limit.",
    "Developer returned no files or exceeded the 5-file limit.",
    "Developer output must contain 1-5 files and a notes array.",
    "Developer output must declare changes or no_changes, files, notes and no_change_evidence.",
  ];
  for (const message of messages) {
    const result = classifyGeminiFailure({ status: 0, message, now });
    assert.equal(result.kind, "agent_output_error");
    assert.equal(Date.parse(result.retry_after), now + 15 * 60_000);
    assert.equal(result.provider_status, null);
  }
});

test("unknown zero-status errors remain non-retryable", () => {
  const result = classifyGeminiFailure({ status: 0, message: "Malformed agent response", now });
  assert.equal(result.kind, "provider_error");
  assert.equal(result.retry_after, null);
});

test("non-retryable provider errors are blocked", () => {
  const result = classifyGeminiFailure({ status: 400, message: "Invalid model name", now });
  assert.equal(result.kind, "provider_error");
  assert.equal(result.retry_after, null);
});

test("parses provider RetryInfo duration values", () => {
  const details = [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "1.25s" }];
  assert.equal(parseGeminiRetryDelay(details), 1.25);
});

test("returns zero for absent or malformed RetryInfo", () => {
  assert.equal(parseGeminiRetryDelay(null), 0);
  assert.equal(parseGeminiRetryDelay([]), 0);
  assert.equal(parseGeminiRetryDelay([{ "@type": "other", retryDelay: "2s" }]), 0);
  assert.equal(parseGeminiRetryDelay([{ "@type": "google.rpc.RetryInfo", retryDelay: "2m" }]), 0);
});


test("bounded exponential backoff normalizes invalid attempts and caps the delay", () => {
  const options = { baseDelayMs: 30_000, maxDelayMs: 6 * 3600_000 };
  assert.equal(calculateExponentialBackoffMs(1, options), 30_000);
  assert.equal(calculateExponentialBackoffMs(2, options), 60_000);
  assert.equal(calculateExponentialBackoffMs(999, options), 6 * 3600_000);
  assert.equal(calculateExponentialBackoffMs(Number.NaN, options), 30_000);
  assert.equal(calculateExponentialBackoffMs(0, options), 30_000);
  assert.throws(() => calculateExponentialBackoffMs(1, { baseDelayMs: 0, maxDelayMs: 10 }), /baseDelayMs/);
});

test("failure checkpoint parser preserves valid structured provider failures", () => {
  const failure = { kind: "provider_error", retry_after: null, message: "Provider rejected the request.", provider_status: 400 };
  const encoded = Buffer.from(JSON.stringify(failure)).toString("base64");
  const parsed = parseAgentFailureCheckpoint(encoded);
  assert.equal(parsed.valid, true);
  assert.deepEqual(parsed.failure, failure);
});

test("failure checkpoint parser rejects malformed base64, JSON, schema and timestamps", () => {
  const invalid = [
    "not-base64?",
    Buffer.from("{broken").toString("base64"),
    Buffer.from(JSON.stringify([])).toString("base64"),
    Buffer.from(JSON.stringify({ kind: "", retry_after: null, message: "bad" })).toString("base64"),
    Buffer.from(JSON.stringify({ kind: "provider_error", retry_after: null, message: "" })).toString("base64"),
    Buffer.from(JSON.stringify({ kind: "provider_error", retry_after: "tomorrow", message: "bad" })).toString("base64"),
    Buffer.from(JSON.stringify({ kind: "daily_quota", retry_after: null, message: "quota" })).toString("base64"),
  ];
  for (const encoded of invalid) assert.equal(parseAgentFailureCheckpoint(encoded).valid, false);
});

test("failure checkpoint parser requires a reset timestamp for quota failures", () => {
  const encoded = Buffer.from(JSON.stringify({
    kind: "monthly_quota",
    retry_after: "2026-12-30T00:00:00.000Z",
    message: "Monthly quota exhausted",
  })).toString("base64");
  const parsed = parseAgentFailureCheckpoint(encoded);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.failure.kind, "monthly_quota");
});
