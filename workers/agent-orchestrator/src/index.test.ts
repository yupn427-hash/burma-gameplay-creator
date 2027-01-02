// Run: node --test workers/agent-orchestrator/src/index.test.ts
// State-machine entry gates + endpoint hardening (item 3 + item 5):
// index.ts had zero tests while P0 bugs lived there.
import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import worker, { MAX_TASK_TEXT_CHARS } from "./index.ts";
import type { Env } from "./types.ts";

const baseEnv = {
  AGENTS_ENABLED: "false",
  AGENT_MODE: "implement",
  GITHUB_OWNER: "yupn427-hash",
  GITHUB_REPO: "burma-gameplay-creator",
  AGENT_LABEL: "agent:ready",
  TRUSTED_AUTHORS: "yupn427-hash",
  GEMINI_MODEL_FAST: "gemini-3.5-flash-lite",
  GEMINI_DAILY_CAP: "50",
  SUPABASE_URL: "https://example.supabase.co",
  GITHUB_TOKEN: "test",
  GEMINI_API_KEY: "test",
  SUPABASE_SERVICE_ROLE_KEY: "test",
  ADMIN_TRIGGER_TOKEN: "secret-token",
} as Env;

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function req(path: string, init: RequestInit = {}, ip = "1.2.3.4"): Request {
  return new Request(`https://orchestrator.example${path}`, {
    ...init,
    headers: { "cf-connecting-ip": ip, ...(init.headers as Record<string, string> ?? {}) },
  });
}

describe("index entry gates", () => {
  it("health reports worker mode without auth", async () => {
    globalThis.fetch = (async () => new Response(JSON.stringify([{ value: "implement" }]), { status: 200 })) as typeof fetch;
    const res = await worker.fetch(req("/health"), baseEnv);
    const body = await res.json() as { ok: boolean; mode: string; enabled: boolean };
    assert.equal(body.ok, true);
    assert.equal(body.mode, "implement");
    assert.equal(body.enabled, false);
  });
  it("/run with kill switch off is disabled, no Gemini/GitHub work", async () => {
    let calls = 0;
    globalThis.fetch = (async () => { calls++; return new Response("[]", { status: 200 }); }) as typeof fetch;
    const res = await worker.fetch(req("/run", { method: "POST", headers: { "x-admin-token": "secret-token" } }, "5.5.5.5"), baseEnv);
    const body = await res.json() as { status: string };
    assert.equal(body.status, "disabled");
    assert.equal(calls, 0);
  });
  it("/run and /task reject wrong admin token", async () => {
    const run = await worker.fetch(req("/run", { method: "POST", headers: { "x-admin-token": "wrong-token!" } }, "6.6.6.6"), baseEnv);
    assert.equal(run.status, 401);
    const task = await worker.fetch(req("/task", { method: "POST", headers: { "x-admin-token": "nope-nope-nope", "content-type": "application/json" }, body: JSON.stringify({ text: "hi" }) }, "6.6.6.7"), baseEnv);
    assert.equal(task.status, 401);
  });
  it("/task rejects overlong text before any conversion spend", async () => {
    let calls = 0;
    globalThis.fetch = (async () => { calls++; return new Response("[]", { status: 200 }); }) as typeof fetch;
    const res = await worker.fetch(req("/task", {
      method: "POST",
      headers: { "x-admin-token": "secret-token", "content-type": "application/json" },
      body: JSON.stringify({ text: "x".repeat(MAX_TASK_TEXT_CHARS + 1) }),
    }, "7.7.7.7"), baseEnv);
    assert.equal(res.status, 400);
    assert.equal(calls, 0);
  });
  it("/task rate limits bursts per IP", async () => {
    globalThis.fetch = (async () => new Response("[]", { status: 200 })) as typeof fetch;
    let last = 0;
    for (let i = 0; i < 12; i++) {
      const res = await worker.fetch(req("/task", {
        method: "POST",
        headers: { "x-admin-token": "secret-token", "content-type": "application/json" },
        body: JSON.stringify({ text: "" }),
      }, "8.8.8.8"), baseEnv);
      last = res.status;
    }
    assert.equal(last, 429);
  });
  it("unknown route 404, status hides usage without token", async () => {
    globalThis.fetch = (async () => new Response(JSON.stringify([{ value: "implement" }]), { status: 200 })) as typeof fetch;
    assert.equal((await worker.fetch(req("/nope"), baseEnv)).status, 404);
    const res = await worker.fetch(req("/status"), baseEnv);
    const body = await res.json() as Record<string, unknown>;
    assert.equal(body.ok, true);
    assert.equal("gemini_today" in body, false);
    assert.equal("tasks" in body, false);
  });
});
