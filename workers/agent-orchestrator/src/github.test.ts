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


import { listIssueComments, listReadyIssues as listReady2 } from "./github.ts";
describe("pagination (audit P1-10)", () => {
  it("comments paginate past 100", async () => {
    const pages: string[] = [];
    globalThis.fetch = (async (url: string) => {
      pages.push(url);
      const page = Number(new URL(url).searchParams.get("page"));
      const batch = page === 1
        ? Array.from({ length: 100 }, (_, i) => ({ id: i, body: "x" }))
        : [{ id: 100, body: "approval" }];
      return new Response(JSON.stringify(batch), { status: 200 });
    }) as typeof fetch;
    const comments = await listIssueComments(env, 7);
    assert.equal(comments.length, 101);
    assert.equal(pages.length, 2);
  });
  it("ready issues paginate and filter PRs", async () => {
    globalThis.fetch = (async (url: string) => {
      const page = Number(new URL(url).searchParams.get("page"));
      const batch = page === 1
        ? Array.from({ length: 100 }, (_, i) => ({ number: i + 1, title: "t", body: "", html_url: "", updated_at: "", user: { login: "x" }, labels: [] }))
        : [{ number: 101, title: "t", body: "", html_url: "", updated_at: "", user: { login: "x" }, labels: [], pull_request: {} }];
      return new Response(JSON.stringify(batch), { status: 200 });
    }) as typeof fetch;
    assert.equal((await listReady2(env)).length, 100);
  });
});

import { getFileContent, FileTooLargeError } from "./github.ts";
describe(">1MB file guard (audit P2)", () => {
  it("refuses to read a file over 1MB", async () => {
    globalThis.fetch = (async () => new Response(JSON.stringify({
      content: "", sha: "abc", size: 2_000_000,
    }), { status: 200 })) as typeof fetch;
    await assert.rejects(getFileContent(env, "src/huge.ts"), FileTooLargeError);
  });
});
