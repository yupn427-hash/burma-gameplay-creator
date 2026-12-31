import test from "node:test";
import assert from "node:assert/strict";
import { isRetryableGitHubCliError, isTrustedAgentComment, listOwnerTaskIssues, reconcileQueue, runGhWithRetry } from "./reconcile-agent-queue.mjs";

const bot = { login: "github-actions[bot]", type: "Bot" };

test("projects owner task issue discovery to bounded metadata and accepts owner casing differences", () => {
  let command;
  const issues = [{ number: 317, body: "<!-- ai-agent-task -->", user: { login: "acme" } }];
  const result = listOwnerTaskIssues("acme/repo", "AcMe", (args) => {
    command = args;
    return issues;
  });
  assert.deepEqual(result, issues);
  assert.deepEqual(command.slice(0, 3), ["api", "--paginate", "--jq"]);
  assert.match(command[3], /^\.\[\] \| select\(/);
  assert.match(command[3], /contains\("<!-- ai-agent-task -->"\)/);
  assert.match(command[3], /select\(has\("pull_request"\) \| not\)/);
  assert.match(command[3], /body: "<!-- ai-agent-task -->"/);
  assert.match(command[3], /tojson$/);
  assert.equal(command[4], "repos/acme/repo/issues?state=all&creator=acme&per_page=100");
});

test("rejects invalid projected owner issue metadata for array responses", () => {
  const invalidResponses = [
    [{ number: 317, body: "<!-- ai-agent-task -->", user: { login: "someone-else" } }],
    [{ number: 317, body: "missing task marker", user: { login: "acme" } }],
    [{ number: 0, body: "<!-- ai-agent-task -->", user: { login: "acme" } }],
    [{ number: 317, body: "<!-- ai-agent-task -->", user: {} }],
  ];
  for (const issues of invalidResponses) {
    assert.throws(
      () => listOwnerTaskIssues("acme/repo", "acme", () => issues),
      /invalid metadata/
    );
  }
});

test("parses compact paginated owner issue output as one JSON object per line", () => {
  const output = [
    JSON.stringify({ number: 317, body: "<!-- ai-agent-task -->", user: { login: "acme" } }),
    JSON.stringify({ number: 318, body: "<!-- ai-agent-task -->", user: { login: "acme" } }),
  ].join("\n");
  const result = listOwnerTaskIssues("acme/repo", "acme", () => output);
  assert.deepEqual(result.map((issue) => issue.number), [317, 318]);
});

function queueWith(status = "in_progress") {
  return { schema_version: 1, tasks: [{
    id: "sample-task", title: "Sample task", description: "Sample task description",
    status, priority: 10, dependencies: [], acceptance_criteria: ["works"],
    attempt_count: 2, created_at: "2026-12-01T00:00:00.000Z", retry_after: null,
    checkpoint: "Started", issue_url: "https://github.com/acme/repo/issues/42",
    updated_at: "2026-12-01T00:00:00.000Z"
  }] };
}
const comments = [{ id: 900, created_at: "2026-12-02T00:00:00.000Z", user: bot, body: "The isolated Agent Team opened a validated pull request: https://github.com/acme/repo/pull/99" }];

const releaseProviders = {
  getWorkflowRuns: async (sha, event) => {
    if (event === "pull_request") {
      return [
        { id: 11, run_number: 11, name: "CI", head_sha: sha, event, status: "completed", conclusion: "success" },
        { id: 12, run_number: 12, name: "Browser E2E", head_sha: sha, event, status: "completed", conclusion: "success" },
      ];
    }
    if (event === "push") {
      return [
        { id: 21, run_number: 21, name: "CI", head_sha: sha, head_branch: "main", event, status: "completed", conclusion: "success" },
      ];
    }
    if (event === "workflow_dispatch") {
      return [
        { id: 22, run_number: 22, name: "Build and deploy to Cloudflare Workers",
          path: ".github/workflows/deploy-cloudflare.yml", head_sha: sha, head_branch: "main",
          event, status: "completed", conclusion: "success" },
      ];
    }
    return [];
  },
  getPullRequestFiles: async () => ["src/lib/example.ts"],
  getDeploymentWorkflowSteps: async (runId) => ({
    run_id: runId,
    steps: [
      { number: 8, name: "Verify deployed Worker health and version", status: "completed", conclusion: "success" },
      { number: 9, name: "Smoke-test the deployed homepage", status: "completed", conclusion: "success" },
    ],
  }),
};

test("marks a task completed only when its PR is merged into main", async () => {
  const result = await reconcileQueue(queueWith(), {
    getIssueComments: async () => comments,
    getPullRequest: async () => ({ merged: true, state: "closed", head: { sha: "pr-head" }, merge_commit_sha: "abc123", base: { ref: "main" } }),
    ...releaseProviders,
    now: Date.parse("2026-12-02T00:00:00.000Z")
  });
  assert.equal(result.changed, 1);
  assert.equal(result.queue.tasks[0].status, "completed");
  assert.match(result.queue.tasks[0].checkpoint, /Started/);
  assert.match(result.queue.tasks[0].checkpoint, /deployment health gates passed/);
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
    getPullRequestEvents: async () => [{ event: "closed", actor: { login: "agent-bot" } }],
    repositoryOwner: "acme",
    now
  });
  assert.equal(result.queue.tasks[0].status, "retry_wait");
  assert.equal(Date.parse(result.queue.tasks[0].retry_after), now + 4 * 3600_000);
});

test("blocks closed PR retries after the maximum automatic attempt count", async () => {
  const queue = queueWith("awaiting_validation");
  queue.tasks[0].attempt_count = 4;
  const result = await reconcileQueue(queue, {
    getIssueComments: async () => comments,
    getPullRequest: async () => ({ merged: false, state: "closed", base: { ref: "main" } }),
    getPullRequestEvents: async () => [{ event: "closed", actor: { login: "agent-bot" } }],
    repositoryOwner: "acme",
    now: Date.parse("2026-12-02T00:00:00.000Z"),
  });
  assert.equal(result.queue.tasks[0].status, "blocked");
  assert.equal(result.queue.tasks[0].retry_after, null);
  assert.match(result.queue.tasks[0].blocked_reason, /Maximum automatic attempts reached/);
  assert.match(result.queue.tasks[0].checkpoint, /Started/);
  assert.match(result.queue.tasks[0].checkpoint, /owner review is required/);
});

test("cancels a retry-wait task when its unmerged PR was closed by the repository owner", async () => {
  const result = await reconcileQueue(queueWith("retry_wait"), {
    getIssueComments: async () => comments,
    getPullRequest: async () => ({ merged: false, state: "closed", base: { ref: "main" } }),
    getPullRequestEvents: async () => [{ event: "closed", actor: { login: "AcMe" } }],
    repositoryOwner: "acme",
    now: Date.parse("2026-12-02T00:00:00.000Z"),
  });
  assert.equal(result.queue.tasks[0].status, "cancelled");
  assert.equal(result.queue.tasks[0].retry_after, null);
  assert.match(result.queue.tasks[0].checkpoint, /task was cancelled/);
});

test("blocks an unmerged PR when its closing actor cannot be verified", async () => {
  const result = await reconcileQueue(queueWith("awaiting_validation"), {
    getIssueComments: async () => comments,
    getPullRequest: async () => ({ merged: false, state: "closed", base: { ref: "main" } }),
    getPullRequestEvents: async () => [],
    repositoryOwner: "acme",
    now: Date.parse("2026-12-02T00:00:00.000Z"),
  });
  assert.equal(result.queue.tasks[0].status, "blocked");
  assert.equal(result.queue.tasks[0].retry_after, null);
  assert.match(result.queue.tasks[0].blocked_reason, /Could not verify who closed/);
});

test("blocks an unmerged PR when GitHub event lookup fails", async () => {
  const result = await reconcileQueue(queueWith("retry_wait"), {
    getIssueComments: async () => comments,
    getPullRequest: async () => ({ merged: false, state: "closed", base: { ref: "main" } }),
    getPullRequestEvents: async () => { throw new Error("GitHub API unavailable"); },
    repositoryOwner: "acme",
    now: Date.parse("2026-12-02T00:00:00.000Z"),
  });
  assert.equal(result.queue.tasks[0].status, "blocked");
  assert.equal(result.queue.tasks[0].retry_after, null);
  assert.match(result.queue.tasks[0].blocked_reason, /GitHub API unavailable/);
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
    getIssueComments: async () => [{ id: 501, created_at: "2026-12-02T00:00:00.001Z", user: bot, body: "<!-- agent-task-failure:" + payload + " -->" }],
    getPullRequest: async () => { throw new Error("PR lookup must not run after failure evidence"); },
    now
  });
  assert.equal(result.queue.tasks[0].status, "retry_wait");
  assert.equal(result.queue.tasks[0].failure_kind, "daily_quota");
  assert.match(result.queue.tasks[0].checkpoint, /Started/);
  assert.match(result.queue.tasks[0].checkpoint, /Agent failure classified as daily_quota/);
  assert.match(result.queue.tasks[0].checkpoint, /Quota deferral does not consume/);
  assert.ok(result.queue.tasks[0].checkpoint.length <= 2000);
  assert.equal(result.queue.tasks[0].attempt_count, 1);
  assert.equal(Date.parse(result.queue.tasks[0].retry_after), now + 24 * 3600_000);
});

test("honors elapsed provider retry timestamps after the scheduler wait and preserves future timestamps", async () => {
  const now = Date.parse("2026-12-02T00:00:00.000Z");
  for (const kind of ["transient_error", "rate_limit"]) {
    for (const offset of [-60_000, 60_000]) {
      const retryAfter = new Date(now + offset).toISOString();
      const payload = Buffer.from(JSON.stringify({
        kind,
        retry_after: retryAfter,
        message: "Temporary provider failure"
      })).toString("base64");
      const commentId = 800 + (kind === "rate_limit" ? 10 : 0) + (offset > 0 ? 1 : 0);
      const result = await reconcileQueue(queueWith(), {
        getIssueComments: async () => [{
          id: commentId,
          created_at: "2026-12-02T00:00:00.001Z",
          user: bot,
          body: "<!-- agent-task-failure:" + payload + " -->"
        }],
        getPullRequest: async () => { throw new Error("PR lookup must not run after failure evidence"); },
        now
      });
      assert.equal(result.queue.tasks[0].status, "retry_wait");
      assert.equal(Date.parse(result.queue.tasks[0].retry_after), Math.max(now, now + offset));
      assert.equal(result.queue.tasks[0].attempt_count, 2);
    }
  }
});

test("does not reprocess a failure comment created before the current retry attempt", async () => {
  const now = Date.parse("2026-12-02T00:00:00.000Z");
  const payload = Buffer.from(JSON.stringify({
    kind: "transient_error",
    retry_after: new Date(now + 4 * 3600_000).toISOString(),
    message: "Previous attempt failed"
  })).toString("base64");
  const queue = queueWith("in_progress");
  queue.tasks[0].attempt_count = 2;
  queue.tasks[0].started_at = "2026-12-02T00:00:00.000Z";
  queue.tasks[0].updated_at = queue.tasks[0].started_at;
  const result = await reconcileQueue(queue, {
    getIssueComments: async () => [{
      id: 777,
      created_at: "2026-12-01T23:59:00.000Z",
      user: bot,
      body: "<!-- agent-task-failure:" + payload + " -->"
    }],
    getPullRequest: async () => { throw new Error("PR lookup must not run for stale failure evidence"); },
    now
  });
  assert.equal(result.queue.tasks[0].status, "in_progress");
  assert.equal(result.queue.tasks[0].attempt_count, 2);
  assert.equal(result.queue.tasks[0].failure_kind, undefined);
  assert.equal(result.queue.tasks[0].last_failure_comment_id, 777);
});

test("does not process the same failure comment twice after a retry starts", async () => {
  const now = Date.parse("2026-12-02T00:00:00.000Z");
  const payload = Buffer.from(JSON.stringify({
    kind: "transient_error",
    retry_after: new Date(now + 4 * 3600_000).toISOString(),
    message: "Previous attempt failed"
  })).toString("base64");
  const queue = queueWith("in_progress");
  queue.tasks[0].attempt_count = 2;
  queue.tasks[0].started_at = "2026-12-01T23:59:00.000Z";
  queue.tasks[0].last_failure_comment_id = 777;
  const result = await reconcileQueue(queue, {
    getIssueComments: async () => [{
      id: 777,
      created_at: "2026-12-01T23:59:30.000Z",
      user: bot,
      body: "<!-- agent-task-failure:" + payload + " -->"
    }],
    getPullRequest: async () => { throw new Error("PR lookup must not run for an already processed failure"); },
    now
  });
  assert.equal(result.queue.tasks[0].status, "in_progress");
  assert.equal(result.queue.tasks[0].attempt_count, 2);
  assert.equal(result.queue.tasks[0].failure_kind, undefined);
});

test("agent output-contract failures receive a bounded retry and block after the attempt limit", async () => {
  const now = Date.parse("2026-12-02T00:00:00.000Z");
  const makeComment = (kind, message, id = 501) => {
    const payload = Buffer.from(JSON.stringify({ kind, retry_after: null, message })).toString("base64");
    return { id, created_at: "2026-12-02T00:00:00.001Z", user: bot, body: "<!-- agent-task-failure:" + payload + " -->" };
  };
  const newFailure = await reconcileQueue(queueWith(), {
    getIssueComments: async () => [makeComment("agent_output_error", "Developer returned no changes or exceeded the 5-file limit.")],
    getPullRequest: async () => { throw new Error("PR lookup must not run after failure evidence"); },
    now,
  });
  assert.equal(newFailure.queue.tasks[0].status, "retry_wait");
  assert.equal(newFailure.queue.tasks[0].failure_kind, "agent_output_error");
  assert.equal(Date.parse(newFailure.queue.tasks[0].retry_after), now + 15 * 60_000);
  assert.equal(newFailure.queue.tasks[0].attempt_count, 2);
  assert.match(newFailure.queue.tasks[0].checkpoint, /bounded retry/);

  const legacyFailure = await reconcileQueue(queueWith(), {
    getIssueComments: async () => [makeComment("provider_error", "Developer output must contain 1-5 files and a notes array.", 502)],
    getPullRequest: async () => { throw new Error("PR lookup must not run after failure evidence"); },
    now,
  });
  assert.equal(legacyFailure.queue.tasks[0].status, "retry_wait");
  assert.equal(legacyFailure.queue.tasks[0].failure_kind, "provider_error");
  assert.equal(Date.parse(legacyFailure.queue.tasks[0].retry_after), now + 15 * 60_000);

  const exhaustedQueue = queueWith();
  exhaustedQueue.tasks[0].attempt_count = 4;
  const exhausted = await reconcileQueue(exhaustedQueue, {
    getIssueComments: async () => [makeComment("agent_output_error", "Developer output must contain 1-5 files and a notes array.", 503)],
    getPullRequest: async () => { throw new Error("PR lookup must not run after failure evidence"); },
    now,
  });
  assert.equal(exhausted.queue.tasks[0].status, "blocked");
  assert.equal(exhausted.queue.tasks[0].retry_after, null);
  assert.match(exhausted.queue.tasks[0].blocked_reason, /Maximum automatic attempts reached/);
});

test("validation failures receive a bounded six-hour retry and block after the attempt limit", async () => {
  const now = Date.parse("2026-12-02T00:00:00.000Z");
  const makeComment = (id = 601) => {
    const payload = Buffer.from(JSON.stringify({
      kind: "validation_error",
      retry_after: null,
      message: "Independent QA or deterministic validation did not pass.",
    })).toString("base64");
    return { id, created_at: "2026-12-02T00:00:00.001Z", user: bot, body: "<!-- agent-task-failure:" + payload + " -->" };
  };
  const retry = await reconcileQueue(queueWith(), {
    getIssueComments: async () => [makeComment()],
    getPullRequest: async () => { throw new Error("PR lookup must not run after validation failure evidence"); },
    now,
  });
  assert.equal(retry.queue.tasks[0].status, "retry_wait");
  assert.equal(retry.queue.tasks[0].failure_kind, "validation_error");
  assert.equal(Date.parse(retry.queue.tasks[0].retry_after), now + 6 * 3600_000);
  assert.equal(retry.queue.tasks[0].attempt_count, 2);

  const exhaustedQueue = queueWith();
  exhaustedQueue.tasks[0].attempt_count = 4;
  const exhausted = await reconcileQueue(exhaustedQueue, {
    getIssueComments: async () => [makeComment(602)],
    getPullRequest: async () => { throw new Error("PR lookup must not run after exhausted validation failure"); },
    now,
  });
  assert.equal(exhausted.queue.tasks[0].status, "blocked");
  assert.equal(exhausted.queue.tasks[0].retry_after, null);
  assert.match(exhausted.queue.tasks[0].blocked_reason, /Maximum automatic attempts reached/);
});

test("publication failures restore one implementation attempt and defer retry for 24 hours", async () => {
  const now = Date.parse("2026-12-02T00:00:00.000Z");
  for (const kind of ["publish_error", "github_permissions"]) {
    const payload = Buffer.from(JSON.stringify({
      kind,
      retry_after: null,
      message: "The validated patch could not be published.",
    })).toString("base64");
    const result = await reconcileQueue(queueWith(), {
      getIssueComments: async () => [{
        id: kind === "publish_error" ? 611 : 612,
        created_at: "2026-12-02T00:00:00.001Z",
        user: bot,
        body: "<!-- agent-task-failure:" + payload + " -->",
      }],
      getPullRequest: async () => { throw new Error("PR lookup must not run after publication failure evidence"); },
      now,
    });
    assert.equal(result.queue.tasks[0].status, "retry_wait");
    assert.equal(result.queue.tasks[0].failure_kind, kind);
    assert.equal(result.queue.tasks[0].attempt_count, 1);
    assert.equal(Date.parse(result.queue.tasks[0].retry_after), now + 24 * 3600_000);
    assert.match(result.queue.tasks[0].checkpoint, /does not consume an implementation attempt/);
  }
});

test("monthly quota failure waits for the provider window without paid fallback", async () => {
  const now = Date.parse("2026-12-02T00:00:00.000Z");
  const payload = Buffer.from(JSON.stringify({
    kind: "monthly_quota",
    retry_after: new Date(now + 30 * 24 * 3600_000).toISOString(),
    message: "Monthly quota exhausted"
  })).toString("base64");
  const result = await reconcileQueue(queueWith(), {
    getIssueComments: async () => [{ id: 501, created_at: "2026-12-02T00:00:00.001Z", user: bot, body: "<!-- agent-task-failure:" + payload + " -->" }],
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
      { id: 501, created_at: "2026-12-02T00:00:00.001Z", user: bot, body: "<!-- agent-task-failure:" + payload + " -->" },
      { id: 900, created_at: "2026-12-02T00:00:00.000Z", user: bot, body: "The isolated Agent Team opened a validated pull request: https://github.com/acme/repo/pull/99" }
    ],
    getPullRequest: async () => ({ merged: true, state: "closed", head: { sha: "pr-head" }, merge_commit_sha: "merged123", base: { ref: "main" } }),
    ...releaseProviders,
    now
  });
  assert.equal(result.queue.tasks[0].status, "completed");
  assert.equal(result.queue.tasks[0].commit_sha, "merged123");
});

test("imports a validated goal plan from an issue checkpoint exactly once", async () => {
  const now = Date.parse("2026-12-02T00:00:00.000Z");
  const goalPlan = {
    goal: { id: "goal-imported", title: "Imported goal", outcome: "Complete it", acceptance_criteria: ["done"] },
    tasks: [
      { id: "task-imported-a", title: "First", acceptance_criteria: ["first done"], priority: 10, risk: "low", dependencies: [] },
      { id: "task-imported-b", title: "Second", acceptance_criteria: ["second done"], priority: 5, risk: "low", dependencies: ["task-imported-a"] }
    ]
  };
  const payload = Buffer.from(JSON.stringify(goalPlan)).toString("base64");
  const issueComments = [{ user: bot, body: "<!-- agent-goal-plan-v1:" + payload + " -->" }];
  const result = await reconcileQueue(queueWith(), {
    getIssueComments: async () => issueComments,
    getPullRequest: async () => ({ merged: false, state: "open", head: { sha: "def456" }, base: { ref: "main" } }),
    now
  });
  assert.deepEqual(result.queue.tasks.slice(1).map((task) => task.id), ["task-imported-a", "task-imported-b"]);
  assert.equal(result.queue.tasks[1].goal_id, "goal-imported");
  assert.equal(result.queue.tasks[1].status, "queued");
  const again = await reconcileQueue(result.queue, {
    getIssueComments: async () => issueComments,
    getPullRequest: async () => ({ merged: false, state: "open", head: { sha: "def456" }, base: { ref: "main" } }),
    now
  });
  assert.equal(again.queue.tasks.length, result.queue.tasks.length);
});
test("records a malformed goal-plan checkpoint without aborting reconciliation", async () => {
  const now = Date.parse("2026-12-02T00:00:00.000Z");
  const result = await reconcileQueue(queueWith(), {
    getIssueComments: async () => [{ user: bot, body: "<!-- agent-goal-plan-v1:bm90anNvbg== -->" }],
    getPullRequest: async () => { throw new Error("must not fetch PR"); },
    now
  });
  assert.equal(result.queue.tasks[0].status, "in_progress");
  assert.match(result.queue.tasks[0].reconciliation_warning, /malformed goal-plan/);
  assert.equal(result.changed, 1);
});

test("trusts only the GitHub Actions bot account", () => {
  assert.equal(isTrustedAgentComment({ user: bot }), true);
  assert.equal(isTrustedAgentComment({ user: { login: "github-actions[bot]", type: "User" } }), false);
  assert.equal(isTrustedAgentComment({ user: { login: "someone", type: "Bot" } }), false);
  assert.equal(isTrustedAgentComment({}), false);
});

test("ignores goal-plan, failure, and PR markers from untrusted comments", async () => {
  const now = Date.parse("2026-12-02T00:00:00.000Z");
  const goalPlan = {
    goal: { id: "goal-attacker", title: "Injected", outcome: "Injected", acceptance_criteria: ["injected"] },
    tasks: []
  };
  const goalPayload = Buffer.from(JSON.stringify(goalPlan)).toString("base64");
  const failurePayload = Buffer.from(JSON.stringify({
    kind: "daily_quota",
    retry_after: new Date(now + 3600_000).toISOString(),
    message: "Injected failure"
  })).toString("base64");
  const attacker = { login: "attacker", type: "User" };
  const result = await reconcileQueue(queueWith(), {
    getIssueComments: async () => [
      { user: attacker, body: "<!-- agent-goal-plan-v1:" + goalPayload + " -->" },
      { user: attacker, body: "<!-- agent-task-failure:" + failurePayload + " -->" },
      { user: attacker, body: "The isolated Agent Team opened a validated pull request: https://github.com/acme/repo/pull/99" }
    ],
    getPullRequest: async () => { throw new Error("must not fetch PR from untrusted evidence"); },
    now
  });
  assert.equal(result.changed, 0);
  assert.equal(result.queue.tasks.length, 1);
  assert.equal(result.queue.tasks[0].status, "in_progress");
  assert.equal(result.queue.tasks[0].failure_kind, undefined);
});

test("a malformed goal-plan on one task does not abort reconciliation of another", async () => {
  const now = Date.parse("2026-12-02T00:00:00.000Z");
  const queue = {
    schema_version: 1,
    tasks: [
      {
        id: "task-a", title: "A", description: "A", status: "in_progress", priority: 10,
        dependencies: [], acceptance_criteria: ["a"], attempt_count: 1,
        created_at: "2026-12-01T00:00:00.000Z", retry_after: null, checkpoint: "Started",
        issue_url: "https://github.com/acme/repo/issues/1", updated_at: "2026-12-01T00:00:00.000Z"
      },
      {
        id: "task-b", title: "B", description: "B", status: "in_progress", priority: 10,
        dependencies: [], acceptance_criteria: ["b"], attempt_count: 1,
        created_at: "2026-12-01T00:00:00.000Z", retry_after: null, checkpoint: "Started",
        issue_url: "https://github.com/acme/repo/issues/2", updated_at: "2026-12-01T00:00:00.000Z"
      }
    ]
  };
  const result = await reconcileQueue(queue, {
    getIssueComments: async (number) => number === 1
      ? [{ user: bot, body: "<!-- agent-goal-plan-v1:bm90anNvbg== -->" }]
      : [{ id: 900, created_at: "2026-12-02T00:00:00.000Z", user: bot, body: "The isolated Agent Team opened a validated pull request: https://github.com/acme/repo/pull/99" }],
    getPullRequest: async () => ({ merged: true, state: "closed", head: { sha: "pr-head" }, merge_commit_sha: "abc123", base: { ref: "main" } }),
    ...releaseProviders,
    now
  });
  assert.match(result.queue.tasks[0].reconciliation_warning, /malformed goal-plan/);
  assert.equal(result.queue.tasks[0].status, "in_progress");
  assert.equal(result.queue.tasks[1].status, "completed");
  assert.equal(result.queue.tasks[1].commit_sha, "abc123");
});


function standaloneGoalPlanIssue(number, { author = "acme", marker = true, pullRequest = false } = {}) {
  return {
    number,
    user: { login: author },
    body: marker ? "Owner-approved Agent Team task.\\n<!-- ai-agent-task -->" : "Ordinary issue without the task marker.",
    ...(pullRequest ? { pull_request: { url: "https://api.github.com/repos/acme/repo/pulls/" + number } } : {}),
  };
}

function goalPlanComment(plan, author = bot) {
  const payload = Buffer.from(JSON.stringify(plan)).toString("base64");
  return { user: author, body: "<!-- agent-goal-plan-v1:" + payload + " -->" };
}

function standalonePlan() {
  return {
    goal: { id: "goal-standalone-import", title: "Standalone goal", outcome: "Import safely", acceptance_criteria: ["Imported once"] },
    tasks: [
      { id: "standalone-task-a", title: "First task", acceptance_criteria: ["First is queued"], priority: 10, risk: "low", dependencies: [] },
      { id: "standalone-task-b", title: "Second task", acceptance_criteria: ["Second is queued"], priority: 5, risk: "low", dependencies: ["standalone-task-a"] },
    ],
  };
}

test("imports a validated plan from a standalone owner-authored task issue and remains idempotent", async () => {
  const now = Date.parse("2026-12-06T00:00:00.000Z");
  const issue = standaloneGoalPlanIssue(317);
  const checkpoint = goalPlanComment(standalonePlan());
  const options = {
    getOwnerIssues: async () => [issue],
    getIssueComments: async (number) => number === 317 ? [checkpoint] : [],
    getPullRequest: async () => { throw new Error("No pull request should be inspected for a newly imported task."); },
    repositoryOwner: "acme",
    now,
  };
  const first = await reconcileQueue(queueWith(), options);
  assert.deepEqual(first.queue.tasks.slice(1).map((task) => task.id), ["standalone-task-a", "standalone-task-b"]);
  assert.equal(first.changed, 2);
  assert.equal(first.queue.tasks[1].goal_id, "goal-standalone-import");
  assert.equal(first.queue.tasks[1].status, "queued");
  assert.deepEqual(first.queue.tasks[2].dependencies, ["standalone-task-a"]);

  const second = await reconcileQueue(first.queue, options);
  assert.equal(second.queue.tasks.length, first.queue.tasks.length);
  assert.equal(second.changed, 0);
});

test("standalone discovery rejects non-owner issues, missing markers, and pull requests", async () => {
  const now = Date.parse("2026-12-06T00:00:00.000Z");
  const planComment = goalPlanComment(standalonePlan());
  let commentLookups = 0;
  const result = await reconcileQueue({ schema_version: 1, tasks: [] }, {
    getOwnerIssues: async () => [
      standaloneGoalPlanIssue(51, { author: "untrusted-user" }),
      standaloneGoalPlanIssue(52, { marker: false }),
      standaloneGoalPlanIssue(53, { pullRequest: true }),
    ],
    getIssueComments: async () => { commentLookups++; return [planComment]; },
    getPullRequest: async () => { throw new Error("No PR lookup expected."); },
    repositoryOwner: "acme",
    now,
  });
  assert.equal(commentLookups, 0);
  assert.equal(result.queue.tasks.length, 0);
  assert.equal(result.changed, 0);
});

test("standalone discovery imports only trusted GitHub Actions goal-plan comments", async () => {
  const now = Date.parse("2026-12-06T00:00:00.000Z");
  const issue = standaloneGoalPlanIssue(317);
  const untrusted = { login: "external-user", type: "User" };
  const result = await reconcileQueue({ schema_version: 1, tasks: [] }, {
    getOwnerIssues: async () => [issue],
    getIssueComments: async () => [goalPlanComment(standalonePlan(), untrusted)],
    getPullRequest: async () => { throw new Error("No PR lookup expected."); },
    repositoryOwner: "acme",
    now,
  });
  assert.equal(result.queue.tasks.length, 0);
  assert.equal(result.changed, 0);
  assert.deepEqual(result.warnings, []);
});

test("malformed and invalid standalone goal plans are ignored with bounded warnings", async () => {
  const now = Date.parse("2026-12-06T00:00:00.000Z");
  const invalidPlan = { goal: { id: "invalid-goal", title: "Invalid", outcome: "Invalid", acceptance_criteria: ["criteria"] }, tasks: [] };
  const malformed = { user: bot, body: "<!-- agent-goal-plan-v1:bm90anNvbg== -->" };
  const result = await reconcileQueue({ schema_version: 1, tasks: [] }, {
    getOwnerIssues: async () => [standaloneGoalPlanIssue(317)],
    getIssueComments: async () => [malformed, goalPlanComment(invalidPlan)],
    getPullRequest: async () => { throw new Error("No PR lookup expected."); },
    repositoryOwner: "acme",
    now,
  });
  assert.equal(result.queue.tasks.length, 0);
  assert.equal(result.changed, 0);
  assert.equal(result.warnings.length, 2);
  assert.match(result.warnings[0], /Ignored invalid Goal Plan/);
  assert.match(result.warnings[1], /Invalid goal plan/);
});


test("owner issue discovery failures do not prevent existing queue reconciliation", async () => {
  const result = await reconcileQueue(queueWith(), {
    getOwnerIssues: async () => { throw new Error("GitHub issue listing unavailable"); },
    getIssueComments: async () => [],
    getPullRequest: async () => { throw new Error("No PR lookup expected."); },
    repositoryOwner: "acme",
    now: Date.parse("2026-12-06T00:00:00.000Z"),
  });
  assert.equal(result.queue.tasks.length, 1);
  assert.equal(result.queue.tasks[0].status, "in_progress");
  assert.equal(result.changed, 0);
  assert.match(result.warnings[0], /issue discovery failed/);
});

test("retries transient and rate-limited read-only GitHub CLI requests with bounded backoff", () => {
  let calls = 0;
  const delays = [];
  const result = runGhWithRetry(["api", "repos/acme/repo/issues"], {
    execute: () => {
      calls += 1;
      if (calls < 3) {
        const error = new Error("request failed");
        error.stderr = Buffer.from(calls === 1 ? "HTTP 503 Service Unavailable" : "API rate limit exceeded");
        throw error;
      }
      return "[]";
    },
    sleep: (milliseconds) => delays.push(milliseconds),
  });
  assert.equal(result, "[]");
  assert.equal(calls, 3);
  assert.deepEqual(delays, [1000, 30000]);
});

test("does not retry permission or validation failures and enforces retry bounds", () => {
  const permissionError = new Error("HTTP 403 Resource not accessible by integration");
  assert.equal(isRetryableGitHubCliError(permissionError), false);
  assert.equal(isRetryableGitHubCliError(new Error("HTTP 502 Bad Gateway")), true);
  assert.throws(() => runGhWithRetry(["api"], {
    execute: () => { throw permissionError; },
    sleep: () => assert.fail("Permission failures must not be retried."),
  }), /after 1 attempt/);
  assert.throws(() => runGhWithRetry(["api"], { maxAttempts: 6 }), /between 1 and 5/);
});

function noOpEvidence(overrides = {}) {
  return {
    schema_version: 1,
    outcome: "no_changes",
    task_id: "sample-task",
    issue_number: 42,
    task_attempt: 2,
    base_sha: "a".repeat(40),
    run_id: 7654321,
    run_attempt: 1,
    acceptance_criteria: ["The existing implementation satisfies the task."],
    no_change_evidence: [{
      criterion: "The existing implementation satisfies the task.",
      rationale: "Existing source and regression tests cover the requirement.",
      files: [{ path: "src/lib/example.ts", sha256: "b".repeat(64) }],
    }],
    security_scan: { schema_version: 1, gate: "PASS", findings: [] },
    reviewers: {
      qa: { approved: true, findings: [], untested_criteria: [] },
      security: { approved: true, gate: "PASS", findings: [] },
    },
    review_gate: { passed: true, blockers: [] },
    validation: {
      job_name: "Validate no-op completion (secret-isolated)",
      conclusion: "success",
      tests: { build: "success", typecheck: "success", lint: "success", app_tests: "success", agent_tests: "success", security_scan: "success" },
    },
    ...overrides,
  };
}
function noOpComment(evidence = noOpEvidence(), user = bot) {
  const encoded = Buffer.from(JSON.stringify(evidence)).toString("base64");
  return {
    id: 901,
    created_at: "2026-12-02T00:00:01.000Z",
    user,
    body: "<!-- agent-task-noop-v1:" + encoded + " -->\nThe existing implementation passed no-op verification.",
  };
}
const noOpProviders = {
  getWorkflowRun: async (runId) => ({
    id: runId, name: "AI Agent Team", path: ".github/workflows/ai-agent-team.yml",
    head_branch: "main", head_sha: "a".repeat(40), run_attempt: 1,
    event: "workflow_dispatch", status: "completed", conclusion: "success",
    created_at: "2026-12-02T00:00:00.500Z",
  }),
  getWorkflowJobs: async () => [
    { name: "Generate proposed patch (secret-isolated)", status: "completed", conclusion: "success", run_attempt: 1 },
    { name: "Validate no-op completion (secret-isolated)", status: "completed", conclusion: "success", run_attempt: 1 },
    { name: "Publish verified no-op completion", status: "completed", conclusion: "success", run_attempt: 1 },
  ],
};

test("completes a no-op task only after exact successful workflow, QA, Security and deterministic test evidence", async () => {
  const result = await reconcileQueue(queueWith(), {
    getIssueComments: async () => [noOpComment()],
    ...noOpProviders,
    now: Date.parse("2026-12-02T00:01:00.000Z"),
  });
  const task = result.queue.tasks[0];
  assert.equal(task.status, "completed");
  assert.equal(task.completion_version, 3);
  assert.equal(task.commit_sha, "a".repeat(40));
  assert.equal(task.no_op_evidence.run_id, 7654321);
  assert.match(task.evidence, /Verified no-op completion/);
  const again = await reconcileQueue(result.queue, {
    getIssueComments: async () => [noOpComment()],
    ...noOpProviders,
    now: Date.parse("2026-12-02T00:02:00.000Z"),
  });
  assert.equal(again.changed, 0);
  assert.equal(again.queue.tasks[0].status, "completed");
});

test("blocks no-op completion when workflow SHA, attempt or required jobs do not match", async () => {
  const badSha = await reconcileQueue(queueWith(), {
    getIssueComments: async () => [noOpComment()],
    ...noOpProviders,
    getWorkflowRun: async (runId) => ({ ...(await noOpProviders.getWorkflowRun(runId)), head_sha: "c".repeat(40) }),
    now: Date.parse("2026-12-02T00:01:00.000Z"),
  });
  assert.equal(badSha.queue.tasks[0].status, "blocked");
  assert.match(badSha.queue.tasks[0].blocked_reason, /provenance/);
  const missingJob = await reconcileQueue(queueWith(), {
    getIssueComments: async () => [noOpComment()],
    ...noOpProviders,
    getWorkflowJobs: async () => [],
    now: Date.parse("2026-12-02T00:01:00.000Z"),
  });
  assert.equal(missingJob.queue.tasks[0].status, "blocked");
});

test("ignores no-op markers from untrusted users and blocks mismatched task or issue evidence", async () => {
  const untrusted = await reconcileQueue(queueWith(), {
    getIssueComments: async () => [noOpComment(noOpEvidence(), { login: "attacker", type: "User" })],
    ...noOpProviders,
    now: Date.parse("2026-12-02T00:01:00.000Z"),
  });
  assert.equal(untrusted.queue.tasks[0].status, "in_progress");
  const mismatch = await reconcileQueue(queueWith(), {
    getIssueComments: async () => [noOpComment(noOpEvidence({ task_id: "other-task" }))],
    ...noOpProviders,
    now: Date.parse("2026-12-02T00:01:00.000Z"),
  });
  assert.equal(mismatch.queue.tasks[0].status, "blocked");
  assert.match(mismatch.queue.tasks[0].blocked_reason, /does not match/);
});


test("waits without blocking while the exact no-op workflow is still running", async () => {
  const result = await reconcileQueue(queueWith(), {
    getIssueComments: async () => [noOpComment()],
    ...noOpProviders,
    getWorkflowRun: async (runId) => ({ ...(await noOpProviders.getWorkflowRun(runId)), status: "in_progress", conclusion: null }),
    now: Date.parse("2026-12-02T00:01:00.000Z"),
  });
  assert.equal(result.queue.tasks[0].status, "in_progress");
  assert.match(result.queue.tasks[0].reconciliation_warning, /still running/);
});

test("blocks failed or cancelled no-op workflow runs and mismatched run attempts", async () => {
  for (const conclusion of ["failure", "cancelled"]) {
    const failed = await reconcileQueue(queueWith(), {
      getIssueComments: async () => [noOpComment()],
      ...noOpProviders,
      getWorkflowRun: async (runId) => ({ ...(await noOpProviders.getWorkflowRun(runId)), conclusion }),
      now: Date.parse("2026-12-02T00:01:00.000Z"),
    });
    assert.equal(failed.queue.tasks[0].status, "blocked");
    assert.match(failed.queue.tasks[0].blocked_reason, /provenance/);
  }
  const attemptMismatch = await reconcileQueue(queueWith(), {
    getIssueComments: async () => [noOpComment()],
    ...noOpProviders,
    getWorkflowRun: async (runId) => ({ ...(await noOpProviders.getWorkflowRun(runId)), run_attempt: 2 }),
    now: Date.parse("2026-12-02T00:01:00.000Z"),
  });
  assert.equal(attemptMismatch.queue.tasks[0].status, "blocked");
});
