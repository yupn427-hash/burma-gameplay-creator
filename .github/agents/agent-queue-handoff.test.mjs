import test from "node:test";
import assert from "node:assert/strict";
import {
  buildQueueAttemptMarker,
  buildQueueIssueBody,
  buildQueueIssueTitle,
  validateQueueIssueHandoff,
  validateQueueIssueIdentity,
} from "./agent-queue-handoff.mjs";

const task = () => ({
  id: "queue-task-alpha",
  title: "Add deterministic queue health checks",
  description: "Implement bounded queue recovery and preserve the owner review boundary.",
  status: "in_progress",
  priority: 60,
  dependencies: [],
  attempt_count: 2,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-18T00:00:00.000Z",
  retry_after: null,
  checkpoint: "Claimed by the scheduled Agent Team run.",
  acceptance_criteria: [
    "Queue claims are idempotent.",
    "Recovery is bounded by the configured attempt limit.",
  ],
  risk: "medium",
  claimed_by: "github-actions:12345",
  issue_url: "https://github.com/acme/repo/issues/42",
});

function fixture() {
  const currentTask = task();
  const issue = {
    number: 42,
    html_url: currentTask.issue_url,
    state: "open",
    title: buildQueueIssueTitle(currentTask),
    body: buildQueueIssueBody(currentTask),
    user: { login: "github-actions[bot]", type: "Bot" },
  };
  const marker = buildQueueAttemptMarker({
    taskId: currentTask.id,
    attemptCount: currentTask.attempt_count,
    runId: 12345,
  });
  const comments = [{
    id: 1,
    user: { login: "github-actions[bot]", type: "Bot" },
    body: marker + "\nScheduled task attempt started.",
  }];
  return { currentTask, issue, comments, queue: { schema_version: 1, tasks: [currentTask] } };
}

test("validates issue ownership and task content before the dispatcher posts an attempt comment", () => {
  const data = fixture();
  const result = validateQueueIssueIdentity({
    task: data.currentTask,
    issue: data.issue,
    repository: "acme/repo",
    issueNumber: 42,
  });
  assert.deepEqual(result, {
    valid: true,
    repository: "acme/repo",
    issue_number: 42,
    issue_url: "https://github.com/acme/repo/issues/42",
    task_id: "queue-task-alpha",
  });
  assert.throws(() => validateQueueIssueIdentity({
    task: data.currentTask,
    issue: { ...data.issue, user: { login: "untrusted-user", type: "User" } },
    repository: "acme/repo",
    issueNumber: 42,
  }), /not created by/);
});

test("builds a bounded owner-review task issue and verifies the exact queue handoff", () => {
  const data = fixture();
  assert.match(data.issue.body, /<!-- ai-agent-task -->/);
  assert.match(data.issue.body, /<!-- queue-task-id: queue-task-alpha -->/);
  assert.match(data.issue.body, /do not merge or deploy/i);
  assert.ok(data.issue.body.length <= 5000);

  const result = validateQueueIssueHandoff({
    ...data,
    repository: "acme/repo",
    taskId: "queue-task-alpha",
    issueNumber: 42,
    attemptCount: 2,
    runId: 12345,
    ownerLogin: "acme",
  });
  assert.deepEqual(result, {
    valid: true,
    repository: "acme/repo",
    issue_number: 42,
    issue_url: "https://github.com/acme/repo/issues/42",
    task_id: "queue-task-alpha",
    attempt_count: 2,
    run_id: 12345,
  });
});

test("rejects a mismatched task, attempt, run, issue number or repository URL", () => {
  const data = fixture();
  const base = {
    ...data,
    repository: "acme/repo",
    taskId: "queue-task-alpha",
    issueNumber: 42,
    attemptCount: 2,
    runId: 12345,
    ownerLogin: "acme",
  };
  for (const change of [
    { taskId: "different-task" },
    { issueNumber: 43 },
    { attemptCount: 1 },
    { runId: 12346 },
    { repository: "other/repo" },
  ]) {
    assert.throws(() => validateQueueIssueHandoff({ ...base, ...change }));
  }
});

test("accepts legacy human-readable issue titles when the canonical task body remains exact", () => {
  const data = fixture();
  const legacyIssue = { ...data.issue, title: "[Agent Queue] Legacy task title" };
  const result = validateQueueIssueIdentity({
    task: data.currentTask,
    issue: legacyIssue,
    repository: "acme/repo",
    issueNumber: 42,
  });
  assert.equal(result.valid, true);
  assert.throws(() => validateQueueIssueIdentity({
    task: data.currentTask,
    issue: { ...legacyIssue, title: " " },
    repository: "acme/repo",
    issueNumber: 42,
  }), /does not match the claimed task/);
});

test("accepts a legacy goal issue whose task marker is authoritative without rewriting its original goal text", () => {
  const data = fixture();
  const legacyGoalIssue = {
    ...data.issue,
    title: "[Agent Queue] Deliver remaining roadmap outcomes",
    body: [
      "<!-- ai-agent-task -->",
      "<!-- queue-task-id: queue-task-alpha -->",
      "# Owner-authorized roadmap goal",
      "Continue the existing roadmap using the approved task pipeline.",
      "Preserve owner review and do not deploy.",
    ].join("\\n"),
  };
  const result = validateQueueIssueIdentity({
    task: data.currentTask,
    issue: legacyGoalIssue,
    repository: "acme/repo",
    issueNumber: 42,
  });
  assert.equal(result.valid, true);
  assert.throws(() => validateQueueIssueIdentity({
    task: data.currentTask,
    issue: { ...legacyGoalIssue, body: legacyGoalIssue.body.replace("queue-task-alpha", "different-task") },
    repository: "acme/repo",
    issueNumber: 42,
  }), /does not match the claimed task/);
});

test("rejects closed issues, pull requests, untrusted authors and issue-content drift", () => {
  const data = fixture();
  const base = {
    ...data,
    repository: "acme/repo",
    taskId: "queue-task-alpha",
    issueNumber: 42,
    attemptCount: 2,
    runId: 12345,
    ownerLogin: "acme",
  };
  assert.throws(() => validateQueueIssueHandoff({
    ...base,
    issue: { ...data.issue, state: "closed" },
  }), /open issue/);
  assert.throws(() => validateQueueIssueHandoff({
    ...base,
    issue: { ...data.issue, pull_request: { url: "https://api.github.com/pulls/42" } },
  }), /open issue/);
  assert.throws(() => validateQueueIssueHandoff({
    ...base,
    issue: { ...data.issue, user: { login: "untrusted-user", type: "User" } },
  }), /not created by/);
  assert.throws(() => validateQueueIssueHandoff({
    ...base,
    issue: { ...data.issue, body: data.issue.body.replace("Queue claims are idempotent.", "Changed criteria.") },
  }), /does not match the claimed task/);
});

test("requires exactly one trusted attempt marker comment for the current run", () => {
  const data = fixture();
  const base = {
    ...data,
    repository: "acme/repo",
    taskId: "queue-task-alpha",
    issueNumber: 42,
    attemptCount: 2,
    runId: 12345,
    ownerLogin: "acme",
  };
  assert.throws(() => validateQueueIssueHandoff({ ...base, comments: [] }), /exactly one trusted attempt marker/);
  assert.throws(() => validateQueueIssueHandoff({
    ...base,
    comments: [{ ...data.comments[0], user: { login: "untrusted-user", type: "User" } }],
  }), /exactly one trusted attempt marker/);
  assert.throws(() => validateQueueIssueHandoff({
    ...base,
    comments: [data.comments[0], data.comments[0]],
  }), /exactly one trusted attempt marker/);
});

test("rejects malformed queue task text and oversized issue bodies", () => {
  assert.throws(() => buildQueueIssueTitle({ id: "../unsafe", title: "unsafe" }), /ID is invalid/);
  assert.throws(() => buildQueueIssueBody({ ...task(), description: " " }), /description is invalid/);
  assert.throws(() => buildQueueIssueBody({
    ...task(),
    description: "x".repeat(5000),
  }), /exceeds the Agent Team task-input limit/);
});
