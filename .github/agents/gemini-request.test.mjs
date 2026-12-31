import test from "node:test";
import assert from "node:assert/strict";
import { fetchGeminiWithRetry, GEMINI_RETRY_DELAY_MS } from "./gemini-request.mjs";

function response(status, body = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    clone() { return { json: async () => body }; },
  };
}

test("retries HTTP 503 exactly once after five seconds", async () => {
  const statuses = [503, 200];
  const waits = [];
  let calls = 0;
  const result = await fetchGeminiWithRetry("https://example.invalid", { method: "POST" }, {
    fetchImpl: async () => { calls++; return response(statuses.shift()); },
    sleepImpl: async (ms) => waits.push(ms),
  });
  assert.equal(result.status, 200);
  assert.equal(calls, 2);
  assert.deepEqual(waits, [5000]);
});

test("retries HTTP 429 exactly once after five seconds", async () => {
  const statuses = [429, 200];
  const waits = [];
  let calls = 0;
  const result = await fetchGeminiWithRetry("https://example.invalid", {}, {
    fetchImpl: async () => { calls++; return response(statuses.shift()); },
    sleepImpl: async (ms) => waits.push(ms),
  });
  assert.equal(result.status, 200);
  assert.equal(calls, 2);
  assert.deepEqual(waits, [GEMINI_RETRY_DELAY_MS]);
});

test("returns the second 503 without a third attempt", async () => {
  let calls = 0;
  const waits = [];
  const result = await fetchGeminiWithRetry("https://example.invalid", {}, {
    fetchImpl: async () => { calls++; return response(503); },
    sleepImpl: async (ms) => waits.push(ms),
  });
  assert.equal(result.status, 503);
  assert.equal(calls, 2);
  assert.deepEqual(waits, [5000]);
});

test("does not retry authentication, validation, or other HTTP failures", async () => {
  for (const status of [400, 401, 403, 404, 500, 502, 504]) {
    let calls = 0;
    const waits = [];
    const result = await fetchGeminiWithRetry("https://example.invalid", {}, {
      fetchImpl: async () => { calls++; return response(status); },
      sleepImpl: async (ms) => waits.push(ms),
    });
    assert.equal(result.status, status);
    assert.equal(calls, 1);
    assert.deepEqual(waits, []);
  }
});

test("does not retry network errors", async () => {
  let calls = 0;
  const waits = [];
  await assert.rejects(fetchGeminiWithRetry("https://example.invalid", {}, {
    fetchImpl: async () => { calls++; throw new Error("network timeout"); },
    sleepImpl: async (ms) => waits.push(ms),
  }), /network timeout/);
  assert.equal(calls, 1);
  assert.deepEqual(waits, []);
});

test("rejects attempts configuration that violates the one-retry contract", async () => {
  await assert.rejects(fetchGeminiWithRetry("https://example.invalid", {}, {
    maxAttempts: 3,
    fetchImpl: async () => response(200),
    sleepImpl: async () => {},
  }), /fixed at one retry/);
});
