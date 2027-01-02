import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { listReadyIssues, GITHUB_FETCH_TIMEOUT_MS } from "./github.ts";
import type { Env } from "./types.ts";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const env = { GITHUB_TOKEN: "t", GITHUB_OWNER: "o", GITHUB_REPO: "r", AGENT_LABEL: "agent:ready" } as unknown as Env;

describe("github fetch timeout (#686)", () => {
  it("passes an abort signal with a bounded timeout", async () => {
    let seenSignal: unknown;
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      seenSignal = init.signal;
      return new Response("[]", { status: 200 });
    }) as typeof fetch;
    await listReadyIssues(env);
    assert.ok(seenSignal instanceof AbortSignal);
    assert.ok(GITHUB_FETCH_TIMEOUT_MS > 0 && GITHUB_FETCH_TIMEOUT_MS <= 30_000);
  });
  it("timeout abort surfaces exact error instead of silent death", async () => {
    globalThis.fetch = (async () => {
      const e = new Error("timed out"); e.name = "TimeoutError"; throw e;
    }) as typeof fetch;
    await assert.rejects(() => listReadyIssues(env), /GitHub API timeout after \d+ms/);
  });
});

