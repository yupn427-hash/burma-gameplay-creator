// Run: node --test workers/agent-orchestrator/src/gemini.test.ts
import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { geminiFetch, geminiModelChain, GEMINI_FALLBACK_MODELS } from "./gemini.ts";
import type { Env } from "./types.ts";

const env = { GEMINI_MODEL_FAST: "gemini-3.5-flash-lite", GEMINI_API_KEY: "test" } as Env;
const ok = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "hi" }] } }] }), { status: 200 });
const err = (status: number) => new Response("nope", { status });
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

describe("gemini fallback chain", () => {
  it("is primary, Hydrogen, Helium — no Antigravity", () => {
    assert.deepEqual(geminiModelChain(env), ["gemini-3.5-flash-lite", "gemini-4-hydrogen", "gemini-helium"]);
    assert.ok(!(GEMINI_FALLBACK_MODELS as readonly string[]).includes("antigravity-preview-05-2026"));
  });
  it("falls to Hydrogen on 429, then Helium, and reports the model used", async () => {
    const calls: string[] = [];
    globalThis.fetch = (async (url: string) => { calls.push(url); return calls.length < 3 ? err(429) : ok(); }) as typeof fetch;
    const r = await geminiFetch(env, "p", 10);
    assert.equal(r.model, "gemini-helium");
    assert.match(calls[0], /gemini-3\.5-flash-lite/);
    assert.match(calls[1], /gemini-4-hydrogen/);
    assert.match(calls[2], /gemini-helium/);
  });
  it("does not mask non-quota errors by switching models", async () => {
    let n = 0;
    globalThis.fetch = (async () => { n++; return err(400); }) as typeof fetch;
    await assert.rejects(geminiFetch(env, "p", 10), /400/);
    assert.equal(n, 1);
  });
  it("throws when every model is quota-limited", async () => {
    globalThis.fetch = (async () => err(429)) as typeof fetch;
    await assert.rejects(geminiFetch(env, "p", 10), /429/);
  });
});

import { geminiJson, RawOutputError, rawOutputOf } from "./gemini.ts";
describe("JSON immediate retry + raw output (2027-01-02)", () => {
  const textRes = (t: string) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] } }] }), { status: 200 });
  it("retries immediately on invalid JSON, no cron wait", async () => {
    let n = 0;
    globalThis.fetch = (async () => textRes(++n === 1 ? "{broken" : '{"files":[]}')) as typeof fetch;
    const r = await geminiJson<{ files: unknown[] }>(env, "p", 100, (x) => Array.isArray(x.files) ? null : "missing files");
    assert.equal(r.requests, 2);
    assert.deepEqual(r.parsed.files, []);
  });
  it("retries on shape failure too", async () => {
    let n = 0;
    globalThis.fetch = (async () => textRes(++n === 1 ? '{"summary":"x"}' : '{"files":[1]}')) as typeof fetch;
    const r = await geminiJson<{ files?: unknown[] }>(env, "p", 100, (x) => Array.isArray(x.files) ? null : "missing files");
    assert.equal(r.requests, 2);
  });
  it("after retry still invalid: RawOutputError carries raw output", async () => {
    globalThis.fetch = (async () => textRes("{nope")) as typeof fetch;
    await assert.rejects(geminiJson(env, "p", 100, () => null), (e: unknown) => {
      assert.ok(e instanceof RawOutputError);
      assert.equal(rawOutputOf(e), "{nope");
      return true;
    });
  });
});

import { GEMINI_FETCH_TIMEOUT_MS } from "./gemini.ts";
describe("gemini timeout + attempt counting (audit P0-3)", () => {
  it("passes an abort signal and counts every HTTP attempt incl fallback", async () => {
    let signals = 0; let n = 0;
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      if (init.signal instanceof AbortSignal) signals++;
      n++; return n < 3 ? err(429) : ok();
    }) as typeof fetch;
    const r = await geminiFetch(env, "p", 10);
    assert.equal(signals, 3);
    assert.equal(r.attempts, 3);
    assert.ok(GEMINI_FETCH_TIMEOUT_MS > 0 && GEMINI_FETCH_TIMEOUT_MS <= 90_000);
  });
  it("timeout throws exact error immediately, no fallback burn", async () => {
    let n = 0;
    globalThis.fetch = (async () => { n++; const e = new Error("t"); e.name = "TimeoutError"; throw e; }) as typeof fetch;
    await assert.rejects(geminiFetch(env, "p", 10), /Gemini API timeout after \d+ms/);
    assert.equal(n, 1);
  });
});

describe("quota guard per HTTP attempt (audit P1-7)", () => {
  it("reserve called before fallback and retry attempts too", async () => {
    let reserves = 0; let n = 0;
    const guard = { reserve: async () => { reserves++; } };
    globalThis.fetch = (async () => { n++; return n === 1 ? err(429) : n === 2 ? err(503) : ok(); }) as typeof fetch;
    const r = await geminiFetch(env, "p", 10, false, guard);
    assert.equal(reserves, 3);
    assert.equal(r.attempts, 3);
  });
  it("guard rejection stops the call before any HTTP attempt", async () => {
    let n = 0;
    const guard = { reserve: async () => { throw new Error("daily Gemini cap 50 reached"); } };
    globalThis.fetch = (async () => { n++; return ok(); }) as typeof fetch;
    await assert.rejects(geminiFetch(env, "p", 10, false, guard), /cap 50/);
    assert.equal(n, 0);
  });
});

import { reviewerModelChain, reviewImplementation } from "./gemini.ts";
describe("reviewer bigger model (Helium)", () => {
  it("chain is Helium, Hydrogen, fast — different from implementer primary", () => {
    assert.deepEqual(reviewerModelChain(env), ["gemini-helium", "gemini-4-hydrogen", "gemini-3.5-flash-lite"]);
  });
  it("review call hits Helium first", async () => {
    const calls: string[] = [];
    globalThis.fetch = (async (url: string) => { calls.push(url); return textRes2("VERDICT: PASS\nok"); }) as typeof fetch;
    const r = await reviewImplementation(env, { title: "t", body: "b" } as never, [{ path: "src/a.ts", content: "export const x = 1;" }]);
    assert.match(calls[0], /gemini-helium/);
    assert.equal(r.model, "gemini-helium");
    assert.equal(r.verdict, "PASS");
  });
});
const textRes2 = (t: string) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] } }] }), { status: 200 });
