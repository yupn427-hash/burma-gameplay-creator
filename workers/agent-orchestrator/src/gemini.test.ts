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
