import test from "node:test";
import assert from "node:assert/strict";
import { reconcileQueue } from "./reconcile-agent-queue.mjs";

function queueWith(status = "in_progress") {
  return { schema_version: 1, tasks: [{
    id: "sample-task", status, issue_url: "https://github.com/acme/repo/issues/42",
    attempt_count: 2, updated_at: "2026-12-01T00:00:00.000Z"
  }] };
}
const comments = [{ body: "The isolated Agent Team opened a validated pull request: https://github.com/acme/repo/pull/99" }];

test("marks a task completed only when its PR is merged into main", async () => {
  const result = await reconcileQueue(queueWith(), {
    getIssueComments: async () => comments,
    getPullRequest: async () => ({ merged: true, state: "closed", merge_commit_sha: "abc123", base: { ref: "main" } }),
    now: Date.parse("2026-12-02T00:00:00.000Z")
  });
  assert.equal(result.changed, 1);
  assert.equal(result.queue.tasks[0].status, "completed");
  assert.match(result.queue.tasks[0].evidence, /abc123/);
});

test("keeps an open PR in awaiting_validation", async () => {
  const result = await reconcileQueue(queueWith(), {
    getIssueComments: async () => comments,
    getPullRequest: async () => ({ merged: false, state: "open", head: { sha: "def456" }, base: { ref: "main" } })
  });
  assert.equal(result.queue.tasks[0].status, "awaiting_validation");
  assert.equal(result.queue.tasks[0].commit_sha, "def456");
});

test("uses bounded retry backoff for a closed unmerged PR", async () => {
  const now = Date.parse("2026-12-02T00:00:00.000Z");
  const result = await reconcileQueue(queueWith("awaiting_validation"), {
    getIssueComments: async () => comments,
    getPullRequest: async () => ({ merged: false, state: "closed", base: { ref: "main" } }),
    now
  });
  assert.equal(result.queue.tasks[0].status, "retry_wait");
  assert.equal(Date.parse(result.queue.tasks[0].retry_after), now + 4 * 3600_000);
});

test("does not complete a merged PR against a non-main branch", async () => {
  const result = await reconcileQueue(queueWith(), {
    getIssueComments: async () => comments,
    getPullRequest: async () => ({ merged: true, state: "closed", merge_commit_sha: "abc123", base: { ref: "develop" } })
  });
  assert.equal(result.queue.tasks[0].status, "blocked");
});

test("daily quota failure schedules a later resume without consuming an implementation attempt", async () => {
  const now = Date.parse("2026-12-02T00:00:00.000Z");
  const payload = Buffer.from(JSON.stringify({
    kind: "daily_quota",
    retry_after: new Date(now + 24 * 3600_000).toISOString(),
    message: "Daily quota exceeded"
  })).toString("base64");
  const result = await reconcileQueue(queueWith(), {
    getIssueComments: async () => [{ body: "<!-- agent-task-failure:" + payload + " -->" }],
    getPullRequest: async () => { throw new Error("PR lookup must not run after failure evidence"); },
    now
  });
  assert.equal(result.queue.tasks[0].status, "retry_wait");
  assert.equal(result.queue.tasks[0].failure_kind, "daily_quota");
  assert.equal(result.queue.tasks[0].attempt_count, 1);
  assert.equal(Date.parse(result.queue.tasks[0].retry_after), now + 24 * 3600_000);
});

test("monthly quota failure waits for the provider window without paid fallback", async () => {
  const now = Date.parse("2026-12-02T00:00:00.000Z");
  const payload = Buffer.from(JSON.stringify({
    kind: "monthly_quota",
    retry_after: new Date(now + 30 * 24 * 3600_000).toISOString(),
    message: "Monthly quota exhausted"
  })).toString("base64");
  const result = await reconcileQueue(queueWith(), {
    getIssueComments: async () => [{ body: "<!-- agent-task-failure:" + payload + " -->" }],
    getPullRequest: async () => { throw new Error("PR lookup must not run after failure evidence"); },
    now
  });
  assert.equal(result.queue.tasks[0].status, "retry_wait");
  assert.equal(result.queue.tasks[0].failure_kind, "monthly_quota");
  assert.equal(result.queue.tasks[0].attempt_count, 1);
  assert.equal(Date.parse(result.queue.tasks[0].retry_after), now + 30 * 24 * 3600_000);
});

test("newer successful PR evidence supersedes an older quota failure", async () => {
  const now = Date.parse("2026-12-02T00:00:00.000Z");
  const payload = Buffer.from(JSON.stringify({
    kind: "daily_quota",
    retry_after: new Date(now + 24 * 3600_000).toISOString(),
    message: "Daily quota exceeded"
  })).toString("base64");
  const result = await reconcileQueue(queueWith(), {
    getIssueComments: async () => [
      { body: "<!-- agent-task-failure:" + payload + " -->" },
      { body: "The isolated Agent Team opened a validated pull request: https://github.com/acme/repo/pull/99" }
    ],
    getPullRequest: async () => ({ merged: true, state: "closed", merge_commit_sha: "merged123", base: { ref: "main" } }),
    now
  });
  assert.equal(result.queue.tasks[0].status, "completed");
  assert.equal(result.queue.tasks[0].commit_sha, "merged123");
});

test("publish permission failure retries later without consuming implementation attempts", async () => {
  const now = Date.parse("2026-12-02T00:00:00.000Z");
  const payload = Buffer.from(JSON.stringify({
    kind: "publish_error",
    retry_after: new Date(now + 24 * 3600_000).toISOString(),
    message: "Actions PR creation permission is disabled"
  })).toString("base64");
  const result = await reconcileQueue(queueWith(), {
    getIssueComments: async () => [{ body: "<!-- agent-task-failure:" + payload + " -->" }],
    getPullRequest: async () => { throw new Error("PR lookup must not run for publish failure"); },
    now
  });
  assert.equal(result.queue.tasks[0].status, "retry_wait");
  assert.equal(result.queue.tasks[0].failure_kind, "publish_error");
  assert.equal(result.queue.tasks[0].attempt_count, 1);
  assert.equal(Date.parse(result.queue.tasks[0].retry_after), now + 24 * 3600_000);
});
