import test from "node:test";
import assert from "node:assert/strict";
import { fetchGeminiWithRetry } from "./gemini-request.mjs";

function response(status, body = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    clone() { return { json: async () => body }; },
  };
}

test("retries a transient 503 and returns the successful response", async () => {
  const statuses = [503, 200];
  const waits = [];
  let calls = 0;
  const result = await fetchGeminiWithRetry("https://example.invalid", { method: "POST" }, {
    fetchImpl: async () => { calls++; return response(statuses.shift()); },
    sleepImpl: async (ms) => waits.push(ms),
  });
  assert.equal(result.status, 200);
  assert.equal(calls, 2);
  assert.deepEqual(waits, [20000]);
});

test("honors Google RetryInfo and does not retry before the requested delay", async () => {
  const waits = [];
  let calls = 0;
  const result = await fetchGeminiWithRetry("https://example.invalid", {}, {
    fetchImpl: async () => ++calls === 1
      ? response(503, { error: { details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "2.5s" }] } })
      : response(200),
    sleepImpl: async (ms) => waits.push(ms),
  });
  assert.equal(result.status, 200);
  assert.deepEqual(waits, [2500]);
});


test("honors a standard Retry-After header before retrying a transient response", async () => {
  const waits = [];
  let calls = 0;
  const result = await fetchGeminiWithRetry("https://example.invalid", {}, {
    fetchImpl: async () => ++calls === 1
      ? { ...response(503), headers: { get: (name) => name === "retry-after" ? "12" : null } }
      : response(200),
    sleepImpl: async (ms) => waits.push(ms),
  });
  assert.equal(result.status, 200);
  assert.equal(calls, 2);
  assert.deepEqual(waits, [12000]);
});

test("does not retry before a Retry-After delay beyond the local wait bound", async () => {
  let calls = 0;
  const waits = [];
  const result = await fetchGeminiWithRetry("https://example.invalid", {}, {
    baseDelayMs: 1000,
    maxDelayMs: 5000,
    fetchImpl: async () => {
      calls++;
      return {
        ...response(503),
        headers: { get: (name) => name === "retry-after" ? "120" : null },
      };
    },
    sleepImpl: async (ms) => waits.push(ms),
  });
  assert.equal(result.status, 503);
  assert.equal(calls, 1);
  assert.deepEqual(waits, []);
});

test("uses a longer bounded backoff for repeated transient 503 responses", async () => {
  const waits = [];
  let calls = 0;
  const result = await fetchGeminiWithRetry("https://example.invalid", {}, {
    fetchImpl: async () => ++calls < 3 ? response(503) : response(200),
    sleepImpl: async (ms) => waits.push(ms),
  });
  assert.equal(result.status, 200);
  assert.equal(calls, 3);
  assert.deepEqual(waits, [20000, 40000]);
});

test("does not retry 429 quota/rate-limit responses", async () => {
  let calls = 0;
  const waits = [];
  const result = await fetchGeminiWithRetry("https://example.invalid", {}, {
    fetchImpl: async () => { calls++; return response(429); },
    sleepImpl: async (ms) => waits.push(ms),
  });
  assert.equal(result.status, 429);
  assert.equal(calls, 1);
  assert.deepEqual(waits, []);
});

test("stops after the configured maximum number of attempts", async () => {
  let calls = 0;
  const waits = [];
  const result = await fetchGeminiWithRetry("https://example.invalid", {}, {
    maxAttempts: 2,
    fetchImpl: async () => { calls++; return response(503); },
    sleepImpl: async (ms) => waits.push(ms),
  });
  assert.equal(result.status, 503);
  assert.equal(calls, 2);
  assert.deepEqual(waits, [20000]);
});

test("does not wait beyond the bounded delay when RetryInfo is too large", async () => {
  let calls = 0;
  const waits = [];
  const result = await fetchGeminiWithRetry("https://example.invalid", {}, {
    baseDelayMs: 1000,
    maxDelayMs: 5000,
    fetchImpl: async () => {
      calls++;
      return response(503, { error: { details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "60s" }] } });
    },
    sleepImpl: async (ms) => waits.push(ms),
  });
  assert.equal(result.status, 503);
  assert.equal(calls, 1);
  assert.deepEqual(waits, []);
});

test("retries transient network errors only up to the attempt limit", async () => {
  let calls = 0;
  const waits = [];
  await assert.rejects(fetchGeminiWithRetry("https://example.invalid", {}, {
    maxAttempts: 3,
    fetchImpl: async () => { calls++; throw new Error("network timeout"); },
    sleepImpl: async (ms) => waits.push(ms),
  }), /network timeout/);
  assert.equal(calls, 3);
  assert.deepEqual(waits, [20000, 40000]);
});
