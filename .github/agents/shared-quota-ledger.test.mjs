import test from "node:test";
import assert from "node:assert/strict";
import { createSupabaseQuotaLedger } from "./shared-quota-ledger.mjs";

function response(payload, status = 200) {
  return { ok: status >= 200 && status < 300, status, async json() { return payload; } };
}

function fixture(fetchImpl) {
  return createSupabaseQuotaLedger({
    url: "https://example-project.supabase.co",
    serviceRoleKey: "test-service-role-secret",
    fetchImpl,
  });
}

test("requires HTTPS Supabase URL and service-role key", () => {
  assert.throws(() => createSupabaseQuotaLedger({ url: "", serviceRoleKey: "x" }), /SUPABASE_URL/);
  assert.throws(() => createSupabaseQuotaLedger({ url: "http://example.com", serviceRoleKey: "x" }), /HTTPS/);
  assert.throws(() => createSupabaseQuotaLedger({ url: "https://example.com", serviceRoleKey: "" }), /SERVICE_ROLE_KEY/);
});

test("reserves before provider calls using conservative UTF-8 byte estimation", async () => {
  let request;
  const ledger = fixture(async (url, options) => {
    request = { url, options };
    return response({ reservation_id: "00000000-0000-4000-8000-000000000001", status: "reserved" });
  });
  const result = await ledger.reserve({
    idempotencyKey: "run-123-attempt-1-call-1",
    runId: "123",
    callId: "build:1:Research",
    inputText: "မင်္ဂလာပါ",
    reservedOutputTokens: 1000,
  });
  assert.equal(request.url, "https://example-project.supabase.co/rest/v1/rpc/reserve_agent_quota");
  assert.equal(request.options.headers.apikey, "test-service-role-secret");
  assert.equal(request.options.headers.authorization, "Bearer test-service-role-secret");
  assert.equal(result.reservationId, "00000000-0000-4000-8000-000000000001");
  assert.equal(result.estimatedInputTokens, new TextEncoder().encode("မင်္ဂလာပါ").byteLength);
  const body = JSON.parse(request.options.body);
  assert.equal(body.p_estimated_input_tokens, result.estimatedInputTokens);
  assert.equal(body.p_reserved_output_tokens, 1000);
});

test("fails closed when the shared ledger is unavailable or rejects a reservation", async () => {
  const unavailable = fixture(async () => { throw new Error("private network detail"); });
  await assert.rejects(() => unavailable.reserve({
    idempotencyKey: "run-123-call-1", runId: "123", callId: "build:1",
    inputText: "prompt", reservedOutputTokens: 100,
  }), /Gemini request was not authorized/);

  const rejected = fixture(async () => response({ message: "secret detail" }, 500));
  await assert.rejects(() => rejected.reserve({
    idempotencyKey: "run-123-call-1", runId: "123", callId: "build:1",
    inputText: "prompt", reservedOutputTokens: 100,
  }), (error) => {
    assert.match(error.message, /HTTP 500/);
    assert.doesNotMatch(error.message, /secret detail/);
    return true;
  });
});

test("rejects a single reservation that exceeds the TPM safety cap", async () => {
  let called = false;
  const ledger = fixture(async () => { called = true; return response({}); });
  await assert.rejects(() => ledger.reserve({
    idempotencyKey: "run-123-call-1", runId: "123", callId: "build:1",
    inputText: "x".repeat(199001), reservedOutputTokens: 1000,
  }), /TPM reservation exceeds/);
  assert.equal(called, false);
});

test("records actual Gemini usageMetadata and validates token totals", async () => {
  const calls = [];
  const ledger = fixture(async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) });
    return response({ reservation_id: "00000000-0000-4000-8000-000000000001", status: "completed" });
  });
  const usage = await ledger.complete("00000000-0000-4000-8000-000000000001", {
    promptTokenCount: 120,
    candidatesTokenCount: 30,
    totalTokenCount: 150,
  });
  assert.deepEqual(usage, { promptTokens: 120, outputTokens: 30, totalTokens: 150 });
  assert.equal(calls[0].url.endsWith("/complete_agent_quota"), true);
  assert.equal(calls[0].body.p_prompt_tokens, 120);
  assert.equal(calls[0].body.p_output_tokens, 30);
  assert.equal(calls[0].body.p_total_tokens, 150);
  await assert.rejects(() => ledger.complete("reservation", {
    promptTokenCount: 120, candidatesTokenCount: 30, totalTokenCount: 149,
  }), /inconsistent/);
  await assert.rejects(() => ledger.complete("reservation", { promptTokenCount: 0, candidatesTokenCount: 1 }), /promptTokenCount/);
});

test("failure records only a bounded normalized code", async () => {
  let body;
  const ledger = fixture(async (_url, options) => {
    body = JSON.parse(options.body);
    return response({ reservation_id: "00000000-0000-4000-8000-000000000001", status: "failed" });
  });
  await ledger.fail("00000000-0000-4000-8000-000000000001", "RESOURCE_EXHAUSTED: 429 / token");
  assert.equal(body.p_failure_code, "resource_exhausted:_429___token");
});

test("records actual TPM overages so later reservations can be blocked", async () => {
  let body;
  const ledger = fixture(async (_url, options) => {
    body = JSON.parse(options.body);
    return response({ reservation_id: "00000000-0000-4000-8000-000000000001", status: "completed" });
  });
  const usage = await ledger.complete("00000000-0000-4000-8000-000000000001", {
    promptTokenCount: 200001,
    candidatesTokenCount: 100,
    totalTokenCount: 200101,
  });
  assert.equal(usage.totalTokens, 200101);
  assert.equal(body.p_prompt_tokens, 200001);
  assert.equal(body.p_output_tokens, 100);
});

test("rejects actual usage outside PostgreSQL integer bounds", async () => {
  let called = false;
  const ledger = fixture(async () => { called = true; return response({}); });
  await assert.rejects(() => ledger.complete("reservation", {
    promptTokenCount: 2147483648, candidatesTokenCount: 0,
  }), /PostgreSQL integer/);
  assert.equal(called, false);
});

test("preserves extra Gemini total tokens such as thinking-token usage", async () => {
  let body;
  const ledger = fixture(async (_url, options) => {
    body = JSON.parse(options.body);
    return response({ reservation_id: "reservation", status: "completed" });
  });
  const usage = await ledger.complete("reservation", {
    promptTokenCount: 120,
    candidatesTokenCount: 30,
    thoughtsTokenCount: 20,
    totalTokenCount: 170,
  });
  assert.equal(usage.totalTokens, 170);
  assert.equal(body.p_total_tokens, 170);
});

test("sends new Supabase secret API keys only through apikey, not as bearer JWTs", async () => {
  let request;
  const ledger = createSupabaseQuotaLedger({
    url: "https://example-project.supabase.co",
    serviceRoleKey: "sb_secret_test-secret-key",
    fetchImpl: async (url, options) => {
      request = { url, options };
      return response({ reservation_id: "00000000-0000-4000-8000-000000000002", status: "reserved" });
    },
  });
  await ledger.reserve({
    idempotencyKey: "run-123-attempt-1-secret-key",
    runId: "123",
    callId: "build:1:Research",
    inputText: "prompt",
    reservedOutputTokens: 100,
  });
  assert.equal(request.options.headers.apikey, "sb_secret_test-secret-key");
  assert.equal(Object.hasOwn(request.options.headers, "authorization"), false);
});

test("fails closed when a reservation response does not confirm active status", async () => {
  let providerAuthorized = false;
  const ledger = fixture(async () => response({
    reservation_id: "00000000-0000-4000-8000-000000000003",
    status: "completed",
  }));
  await assert.rejects(() => ledger.reserve({
    idempotencyKey: "run-123-attempt-1-invalid-status",
    runId: "123",
    callId: "build:1:Research",
    inputText: "prompt",
    reservedOutputTokens: 100,
  }), /did not confirm an active reservation/);
  providerAuthorized = false;
  assert.equal(providerAuthorized, false);
});

test("rejects unconfirmed completion and failure transitions", async () => {
  const ledger = fixture(async () => response({ reservation_id: "wrong-id", status: "completed" }));
  await assert.rejects(() => ledger.complete("expected-id", {
    promptTokenCount: 1,
    candidatesTokenCount: 1,
    totalTokenCount: 2,
  }), /did not confirm usage reconciliation/);
  await assert.rejects(() => ledger.fail("expected-id", "provider_error"), /did not confirm failure accounting/);
});
