import test from "node:test";
import assert from "node:assert/strict";
import { isEligibleManualDispatchIssue, isQueueTaskIssue, resolveExecutionMode } from "./agent-queue-dispatcher.mjs";

const base = {
  actor: "yupn427-hash",
  repositoryOwner: "yupn427-hash",
  ref: "refs/heads/main",
};

test("routes owner schedule and blank manual dispatch to the durable queue", () => {
  assert.deepEqual(resolveExecutionMode({
    ...base,
    eventName: "schedule",
    event: {},
  }), {
    authorized: true,
    mode: "queue",
    issueNumber: null,
  });
  assert.deepEqual(resolveExecutionMode({
    ...base,
    eventName: "workflow_dispatch",
    inputIssueNumber: "",
    event: {},
  }), {
    authorized: true,
    mode: "queue",
    issueNumber: null,
  });
});

test("routes owner manual dispatch with a valid issue number to direct execution", () => {
  assert.deepEqual(resolveExecutionMode({
    ...base,
    eventName: "workflow_dispatch",
    inputIssueNumber: "527",
    event: {},
  }), {
    authorized: true,
    mode: "direct",
    issueNumber: 527,
  });
});

test("preserves owner-created app issue and explicit agent-label triggers", () => {
  assert.deepEqual(resolveExecutionMode({
    ...base,
    eventName: "issues",
    event: {
      action: "opened",
      issue: { number: 503, title: "app-issue-503-friendly-creator-style-separation" },
    },
  }), {
    authorized: true,
    mode: "direct",
    issueNumber: 503,
  });
  assert.deepEqual(resolveExecutionMode({
    ...base,
    eventName: "issues",
    event: {
      action: "opened",
      issue: {
        number: 504,
        title: "[App Task] Improve mobile layout",
        body: "<!-- ai-agent-task -->\n<!-- app-agent-task-user:u1 -->\n\nImprove mobile layout",
      },
    },
  }), {
    authorized: true,
    mode: "direct",
    issueNumber: 504,
  });
  assert.equal(resolveExecutionMode({
    ...base,
    eventName: "issues",
    event: {
      action: "opened",
      issue: {
        number: 505,
        title: "[App Task] Unmarked issue",
        body: "No task marker present",
      },
    },
  }).authorized, false);
  assert.deepEqual(resolveExecutionMode({
    ...base,
    eventName: "issues",
    event: {
      action: "labeled",
      label: { name: "agent:run" },
      issue: { number: 528, title: "Provider fallback" },
    },
  }), {
    authorized: true,
    mode: "direct",
    issueNumber: 528,
  });
  assert.deepEqual(resolveExecutionMode({
    ...base,
    eventName: "issues",
    event: {
      action: "labeled",
      label: { name: "agent-task" },
      issue: { number: 521, title: "Provider-free maintenance" },
    },
  }), {
    authorized: true,
    mode: "direct",
    issueNumber: 521,
  });
});

test("queue task issues cannot bypass same-run context verification through direct issue triggers", () => {
  const issue = {
    number: 42,
    title: "Agent Task: queue-task-alpha — Queue health",
    body: "<!-- ai-agent-task -->\\n<!-- queue-task-id: queue-task-alpha -->\\nTask details.",
  };
  assert.equal(isQueueTaskIssue(issue), true);
  const result = resolveExecutionMode({
    ...base,
    eventName: "issues",
    event: {
      action: "labeled",
      label: { name: "agent:run" },
      issue,
    },
  });
  assert.equal(result.authorized, false);
  assert.match(result.reason, /verified same-run queue handoff/);
});


test("manual dispatch rejects queue-created issues before direct execution", () => {
  assert.equal(isEligibleManualDispatchIssue({
    number: 571,
    state: "open",
    title: "Agent Task: queue-task-alpha — Queue health",
    body: "<!-- ai-agent-task -->\\n<!-- queue-task-id: queue-task-alpha -->\\nTask details.",
  }), false);
});

test("manual dispatch allows ordinary open non-queue issues", () => {
  assert.equal(isEligibleManualDispatchIssue({
    number: 572,
    state: "open",
    title: "Ordinary owner-approved task",
    body: "A normal issue without a queue task marker.",
  }), true);
});

test("manual dispatch rejects closed, pull-request, or incomplete issues", () => {
  const baseIssue = {
    state: "open",
    title: "Ordinary owner-approved task",
    body: "A normal issue without a queue task marker.",
  };
  assert.equal(isEligibleManualDispatchIssue({ ...baseIssue, state: "closed" }), false);
  assert.equal(isEligibleManualDispatchIssue({ ...baseIssue, pull_request: {} }), false);
  assert.equal(isEligibleManualDispatchIssue({ ...baseIssue, title: " " }), false);
  assert.equal(isEligibleManualDispatchIssue({ ...baseIssue, body: "" }), false);
});

test("fails closed for non-owner, non-main, unsupported or malformed triggers", () => {
  const invalid = [
    { ...base, actor: "untrusted-user", eventName: "schedule" },
    { ...base, ref: "refs/heads/feature", eventName: "schedule" },
    { ...base, eventName: "workflow_dispatch", inputIssueNumber: "0" },
    { ...base, eventName: "workflow_dispatch", inputIssueNumber: "not-a-number" },
    { ...base, eventName: "issues", event: { action: "opened", issue: { number: 10, title: "ordinary issue" } } },
    { ...base, eventName: "issues", event: { action: "labeled", label: { name: "bug" }, issue: { number: 10 } } },
    { ...base, eventName: "issues", event: { action: "labeled", label: { name: "agent:run" }, issue: { number: 10, state: "closed" } } },
    { ...base, eventName: "pull_request", event: {} },
  ];
  for (const input of invalid) {
    assert.equal(resolveExecutionMode({ ...input, event: input.event || {} }).authorized, false);
  }
});
