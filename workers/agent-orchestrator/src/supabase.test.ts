// Run: node --test workers/agent-orchestrator/src/supabase.test.ts
import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { claimTask, releaseLock, SUPABASE_FETCH_TIMEOUT_MS } from "./supabase.ts";
import type { Env } from "./types.ts";
const env = { SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "sb_secret_test" } as Env;
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
const task = { repo: "o/r", issue_number: 7, issue_title: "t", state: "implementing", target_files: ["src/a.ts"], attempts: 1, branch: "agent/issue-7", allowedStates: ["queued", "fix_needed"] };

describe("atomic task lock CAS (audit P0-2)", () => {
  it("new task insert wins the lock with a token", async () => {
    const calls: string[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push(`${init.method} ${url}`);
      assert.ok(init.signal instanceof AbortSignal);
      return json([{ id: "task-1" }]);
    }) as typeof fetch;
    const claim = await claimTask(env, task);
    assert.equal(claim?.id, "task-1");
    assert.ok(claim && claim.lockToken > new Date().toISOString());
    assert.equal(calls.length, 1);
  });
  it("existing task: conditional PATCH only when lock absent/expired and state allowed", async () => {
    const calls: Array<{ method: string; url: string }> = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push({ method: init.method ?? "GET", url });
      return calls.length === 1 ? json([]) : json([{ id: "task-1" }]);
    }) as typeof fetch;
    const claim = await claimTask(env, task);
    assert.equal(claim?.id, "task-1");
    assert.equal(calls[1].method, "PATCH");
    assert.match(calls[1].url, /state=in\.\(queued,fix_needed\)/);
    assert.match(calls[1].url, /or=\(lock_expires_at\.is\.null,lock_expires_at\.lt\./);
  });
  it("loser gets null when another tick holds the lock", async () => {
    globalThis.fetch = (async () => json([])) as typeof fetch;
    assert.equal(await claimTask(env, task), null);
  });
  it("release only with matching token; timeout is bounded", async () => {
    let seen = "";
    globalThis.fetch = (async (url: string) => { seen = url; return json([]); }) as typeof fetch;
    await releaseLock(env, "task-1", "2027-01-02T10:10:00.000Z");
    assert.match(seen, /lock_expires_at=eq\.2027-01-02T10%3A10%3A00\.000Z/);
    assert.ok(SUPABASE_FETCH_TIMEOUT_MS > 0 && SUPABASE_FETCH_TIMEOUT_MS <= 30_000);
  });
});

import { reserveGeminiRequest, QuotaExhaustedError } from "./supabase.ts";
describe("atomic quota reserve (audit P1-7)", () => {
  it("CAS increments and re-checks cap; exhausted throws typed error", async () => {
    let count = 41;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      if ((init.method ?? "GET") === "GET") return json([{ gemini_requests: count }]);
      if (init.method === "PATCH") {
        const m = url.match(/gemini_requests=eq\.(\d+)/);
        if (m && Number(m[1]) === count) { count++; return json([{ gemini_requests: count }]); }
        return json([]);
      }
      return json([]);
    }) as typeof fetch;
    await reserveGeminiRequest(env, 42);
    assert.equal(count, 42);
    await assert.rejects(reserveGeminiRequest(env, 42), QuotaExhaustedError);
    assert.equal(count, 42);
  });
  it("CAS loss retries with fresh count instead of double-counting", async () => {
    let count = 10; let patches = 0;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      if ((init.method ?? "GET") === "GET") return json([{ gemini_requests: count }]);
      if (init.method === "PATCH") {
        patches++;
        if (patches === 1) { count = 11; return json([]); } // concurrent tick won
        const m = url.match(/gemini_requests=eq\.(\d+)/);
        if (m && Number(m[1]) === count) { count++; return json([{ gemini_requests: count }]); }
        return json([]);
      }
      return json([]);
    }) as typeof fetch;
    await reserveGeminiRequest(env, 50);
    assert.equal(count, 12);
    assert.equal(patches, 2);
  });
});
