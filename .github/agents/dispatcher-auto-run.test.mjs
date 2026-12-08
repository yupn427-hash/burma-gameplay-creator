import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  DISPATCH_LABEL,
  DISPATCHER_WORKFLOW_PATH,
  TASK_MARKER,
  createDispatcherProof,
  extractIssueTask,
  validateDispatcherIssue,
  verifyAgentHandoff,
} from "./dispatcher-auto-run.mjs";

const owner = "yupn427-hash";
const repository = "yupn427-hash/burma-gameplay-creator";
const issueNumber = 842;
const task = "Review the application architecture and report risks.";
const issue = {
  number: issueNumber,
  state: "open",
  author_association: "OWNER",
  user: { login: owner },
  labels: [{ name: DISPATCH_LABEL }],
  body: TASK_MARKER + "\n" + task,
};

function makeRun(overrides = {}) {
  return {
    id: 99123,
    event: "issues",
    status: "completed",
    conclusion: "success",
    path: DISPATCHER_WORKFLOW_PATH + "@refs/heads/main",
    head_branch: "main",
    actor: { login: owner },
    repository: { full_name: repository },
    ...overrides,
  };
}

function makeProof(overrides = {}) {
  return {
    ...createDispatcherProof({
      repository,
      runId: 99123,
      issueNumber,
      ownerLogin: owner,
      task,
    }),
    ...overrides,
  };
}

test("extracts one marked multiline issue task", () => {
  const result = extractIssueTask(TASK_MARKER + "\nfirst line\nsecond line");
  assert.equal(result.valid, true);
  assert.equal(result.task, "first line\nsecond line");
});

test("rejects missing, duplicate, empty and oversized task markers", () => {
  assert.equal(extractIssueTask("task without marker").valid, false);
  assert.equal(extractIssueTask(TASK_MARKER + "\n" + TASK_MARKER + "\ntask").valid, false);
  assert.equal(extractIssueTask(TASK_MARKER + "\n  ").valid, false);
  assert.equal(extractIssueTask(TASK_MARKER + "\n" + "x".repeat(5001)).valid, false);
});

test("allows only an Owner-opened issue carrying dispatcher:auto", () => {
  const result = validateDispatcherIssue({
    action: "opened",
    issue,
    repositoryOwner: owner,
  });
  assert.equal(result.allowed, true);
  assert.equal(result.issueNumber, issueNumber);
  assert.equal(result.taskId, "dispatcher-issue-" + issueNumber);
  assert.equal(result.attemptCount, 1);
  assert.equal(result.task, task);
});

test("rejects every event action except issues.opened", () => {
  for (const action of ["labeled", "reopened", "edited", "closed", ""]) {
    assert.equal(validateDispatcherIssue({ action, issue, repositoryOwner: owner }).allowed, false);
  }
});

test("rejects non-owner, mismatched owner login, closed and unlabelled issues", () => {
  assert.equal(validateDispatcherIssue({
    action: "opened",
    issue: { ...issue, author_association: "MEMBER" },
    repositoryOwner: owner,
  }).allowed, false);
  assert.equal(validateDispatcherIssue({
    action: "opened",
    issue: { ...issue, user: { login: "another-user" } },
    repositoryOwner: owner,
  }).allowed, false);
  assert.equal(validateDispatcherIssue({
    action: "opened",
    issue: { ...issue, state: "closed" },
    repositoryOwner: owner,
  }).allowed, false);
  assert.equal(validateDispatcherIssue({
    action: "opened",
    issue: { ...issue, labels: [{ name: "bug" }] },
    repositoryOwner: owner,
  }).allowed, false);
});

test("rejects pull requests, malformed issues and invalid issue numbers", () => {
  assert.equal(validateDispatcherIssue({
    action: "opened",
    issue: { ...issue, pull_request: { url: "https://api.github.com/pulls/1" } },
    repositoryOwner: owner,
  }).allowed, false);
  assert.equal(validateDispatcherIssue({
    action: "opened",
    issue: { ...issue, number: 0 },
    repositoryOwner: owner,
  }).allowed, false);
  assert.equal(validateDispatcherIssue({
    action: "opened",
    issue: null,
    repositoryOwner: owner,
  }).allowed, false);
});

test("verifies a dispatcher run, proof, Owner issue and exact task binding", () => {
  const result = verifyAgentHandoff({
    run: makeRun(),
    proof: makeProof(),
    issue,
    repository,
    repositoryOwner: owner,
    runId: 99123,
    issueNumber,
    taskId: "dispatcher-issue-" + issueNumber,
    task,
  });
  assert.deepEqual(result, {
    valid: true,
    reason: "Dispatcher run, proof artifact, Owner issue and task identity verified.",
  });
});

test("rejects failed, non-issue, wrong-workflow, wrong-branch and non-owner dispatcher runs", () => {
  const base = {
    proof: makeProof(),
    issue,
    repository,
    repositoryOwner: owner,
    runId: 99123,
    issueNumber,
    taskId: "dispatcher-issue-" + issueNumber,
    task,
  };
  for (const run of [
    makeRun({ conclusion: "failure" }),
    makeRun({ event: "workflow_dispatch" }),
    makeRun({ path: ".github/workflows/ai-agent-team.yml@refs/heads/main" }),
    makeRun({ head_branch: "feature" }),
    makeRun({ actor: { login: "not-owner" } }),
  ]) {
    assert.equal(verifyAgentHandoff({ ...base, run }).valid, false);
  }
});

test("rejects mismatched proof identity and task digest", () => {
  const base = {
    run: makeRun(),
    issue,
    repository,
    repositoryOwner: owner,
    runId: 99123,
    issueNumber,
    taskId: "dispatcher-issue-" + issueNumber,
    task,
  };
  assert.equal(verifyAgentHandoff({
    ...base,
    proof: makeProof({ issue_number: issueNumber + 1 }),
  }).valid, false);
  assert.equal(verifyAgentHandoff({
    ...base,
    proof: makeProof({ task_sha256: createHash("sha256").update("different").digest("hex") }),
  }).valid, false);
  assert.equal(verifyAgentHandoff({
    ...base,
    task: "different task",
  }).valid, false);
});

test("rejects changed issue ownership, label, state and task content", () => {
  const base = {
    run: makeRun(),
    proof: makeProof(),
    repository,
    repositoryOwner: owner,
    runId: 99123,
    issueNumber,
    taskId: "dispatcher-issue-" + issueNumber,
    task,
  };
  for (const changedIssue of [
    { ...issue, state: "closed" },
    { ...issue, author_association: "CONTRIBUTOR" },
    { ...issue, labels: [] },
    { ...issue, body: TASK_MARKER + "\nchanged task" },
  ]) {
    assert.equal(verifyAgentHandoff({ ...base, issue: changedIssue }).valid, false);
  }
});
