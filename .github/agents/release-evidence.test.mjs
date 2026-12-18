import test from "node:test";
import assert from "node:assert/strict";
import { evaluateReleaseEvidence, requiredPullRequestWorkflows } from "./release-evidence.mjs";

const pullRequest = {
  merged: true,
  base: { ref: "main" },
  head: { sha: "pr-head-123" },
  merge_commit_sha: "main-merge-456",
};
const run = (name, sha, event, id, branch) => ({
  name,
  head_sha: sha,
  event,
  path: name === "Build and deploy to Cloudflare Workers"
    ? ".github/workflows/deploy-cloudflare.yml"
    : undefined,
  status: "completed",
  conclusion: "success",
  id,
  run_number: id,
  head_branch: branch,
  updated_at: "2026-12-05T12:00:00.000Z",
});
const completeEvidence = {
  pullRequest,
  changedFiles: [".github/agents/task-queue.mjs"],
  prWorkflowRuns: [
    run("CI", "pr-head-123", "pull_request", 11),
    run("Browser E2E", "pr-head-123", "pull_request", 12),
    run("Validate Agent Queue", "pr-head-123", "pull_request", 13),
  ],
  mainWorkflowRuns: [run("CI", "main-merge-456", "push", 21, "main")],
  deploymentWorkflowRuns: [
    run("Build and deploy to Cloudflare Workers", "main-merge-456", "workflow_dispatch", 22, "main"),
  ],
  deploymentWorkflowSteps: {
    run_id: 22,
    steps: [
      { number: 8, name: "Verify deployed Worker health and version", status: "completed", conclusion: "success" },
      { number: 9, name: "Smoke-test the deployed homepage", status: "completed", conclusion: "success" },
    ],
  },
};

test("requires workflow syntax validation when a PR changes GitHub Actions workflows", () => {
  const required = requiredPullRequestWorkflows([".github/workflows/ai-agent-team.yml"]);
  assert.ok(required.includes("Validate GitHub Actions Workflows"));
});

test("requires queue validation only when Agent Ops paths change", () => {
  assert.deepEqual(requiredPullRequestWorkflows(["src/lib/example.ts"]), ["CI", "Browser E2E"]);
  assert.deepEqual(
    requiredPullRequestWorkflows([".github/agents/task-queue.mjs"]),
    ["CI", "Browser E2E", "Validate Agent Queue"],
  );
});

test("accepts complete exact-SHA PR, main CI and deployment evidence", () => {
  const result = evaluateReleaseEvidence(completeEvidence);
  assert.equal(result.complete, true);
  assert.deepEqual(result.missing, []);
  assert.equal(result.evidence.pr_head_sha, "pr-head-123");
  assert.equal(result.evidence.merge_commit_sha, "main-merge-456");
  assert.equal(result.evidence.deployment_run_id, 22);
});

test("does not accept a PR check from a different head SHA", () => {
  const input = structuredClone(completeEvidence);
  input.prWorkflowRuns[0].head_sha = "stale-head";
  const result = evaluateReleaseEvidence(input);
  assert.equal(result.complete, false);
  assert.ok(result.missing.some((item) => item.includes("CI") && item.includes("pr-head-123")));
});

test("does not accept a failed or incomplete required workflow", () => {
  const input = structuredClone(completeEvidence);
  input.prWorkflowRuns[1].conclusion = "failure";
  input.prWorkflowRuns[2].status = "in_progress";
  const result = evaluateReleaseEvidence(input);
  assert.equal(result.complete, false);
  assert.equal(result.missing.length, 2);
});

test("does not complete before main CI and production deployment finish", () => {
  const input = structuredClone(completeEvidence);
  input.mainWorkflowRuns = [];
  input.deploymentWorkflowRuns = [];
  const result = evaluateReleaseEvidence(input);
  assert.equal(result.complete, false);
  assert.ok(result.missing.some((item) => item.includes("Main CI")));
  assert.ok(result.missing.some((item) => item.includes("Production deployment")));
});

test("does not accept main CI or deployment from another merge SHA or branch", () => {
  const input = structuredClone(completeEvidence);
  input.mainWorkflowRuns[0].head_sha = "other-merge";
  input.deploymentWorkflowRuns[0].head_branch = "feature";
  const result = evaluateReleaseEvidence(input);
  assert.equal(result.complete, false);
  assert.equal(result.missing.length, 2);
});

test("rejects push-triggered or lookalike workflows as production deployment evidence", () => {
  const pushTriggered = structuredClone(completeEvidence);
  pushTriggered.deploymentWorkflowRuns[0].event = "push";
  assert.equal(evaluateReleaseEvidence(pushTriggered).complete, false);

  const lookalike = structuredClone(completeEvidence);
  lookalike.deploymentWorkflowRuns[0].path = ".github/workflows/other-deploy.yml";
  assert.equal(evaluateReleaseEvidence(lookalike).complete, false);
});

test("rejects unmerged PRs and malformed changed-file evidence", () => {
  const unmerged = evaluateReleaseEvidence({
    ...completeEvidence,
    pullRequest: { ...pullRequest, merged: false },
  });
  assert.equal(unmerged.complete, false);
  assert.match(unmerged.missing[0], /merged PR/);

  const malformed = evaluateReleaseEvidence({ ...completeEvidence, changedFiles: "not-an-array" });
  assert.equal(malformed.complete, false);
  assert.match(malformed.missing[0], /array of paths/);
});

test("blocks completion when any triggered optional PR workflow fails", () => {
  const input = structuredClone(completeEvidence);
  input.prWorkflowRuns.push(run("Validate UI Changes", "pr-head-123", "pull_request", 14));
  input.prWorkflowRuns.at(-1).conclusion = "failure";
  const result = evaluateReleaseEvidence(input);
  assert.equal(result.complete, false);
  assert.ok(result.missing.some((item) => item.includes("Validate UI Changes")));
});

test("allows optional path-filtered workflows to be skipped", () => {
  const input = structuredClone(completeEvidence);
  input.prWorkflowRuns.push({
    ...run("Validate UI Changes", "pr-head-123", "pull_request", 14),
    conclusion: "skipped",
  });
  const result = evaluateReleaseEvidence(input);
  assert.equal(result.complete, true);
});


test("does not accept a deployment without both successful production health gates", () => {
  const noSteps = structuredClone(completeEvidence);
  noSteps.deploymentWorkflowSteps = { run_id: 22, steps: [] };
  const missing = evaluateReleaseEvidence(noSteps);
  assert.equal(missing.complete, false);
  assert.ok(missing.missing.some((item) => item.includes("Verify deployed Worker health")));
  assert.ok(missing.missing.some((item) => item.includes("Smoke-test the deployed homepage")));

  const wrongRun = structuredClone(completeEvidence);
  wrongRun.deploymentWorkflowSteps.run_id = 99;
  assert.equal(evaluateReleaseEvidence(wrongRun).complete, false);

  const failedHomepage = structuredClone(completeEvidence);
  failedHomepage.deploymentWorkflowSteps.steps[1].conclusion = "failure";
  assert.equal(evaluateReleaseEvidence(failedHomepage).complete, false);
});


test("rejects successful-looking workflow evidence without verified run identifiers", () => {
  const missingPrRunId = structuredClone(completeEvidence);
  delete missingPrRunId.prWorkflowRuns[0].id;
  assert.equal(evaluateReleaseEvidence(missingPrRunId).complete, false);

  const missingMainRunNumber = structuredClone(completeEvidence);
  delete missingMainRunNumber.mainWorkflowRuns[0].run_number;
  assert.equal(evaluateReleaseEvidence(missingMainRunNumber).complete, false);

  const missingHealthStepNumber = structuredClone(completeEvidence);
  delete missingHealthStepNumber.deploymentWorkflowSteps.steps[0].number;
  assert.equal(evaluateReleaseEvidence(missingHealthStepNumber).complete, false);
});
test("requires queue validation only when Agent Ops paths change", () => {
  assert.deepEqual(requiredPullRequestWorkflows(["src/lib/example.ts"]), ["CI", "Browser E2E"]);
  assert.deepEqual(
    requiredPullRequestWorkflows([".github/agents/task-queue.mjs"]),
    ["CI", "Browser E2E", "Validate Agent Queue"],
  );
});

test("accepts complete exact-SHA PR, main CI and deployment evidence", () => {
  const result = evaluateReleaseEvidence(completeEvidence);
  assert.equal(result.complete, true);
  assert.deepEqual(result.missing, []);
  assert.equal(result.evidence.pr_head_sha, "pr-head-123");
  assert.equal(result.evidence.merge_commit_sha, "main-merge-456");
  assert.equal(result.evidence.deployment_run_id, 22);
});

test("does not accept a PR check from a different head SHA", () => {
  const input = structuredClone(completeEvidence);
  input.prWorkflowRuns[0].head_sha = "stale-head";
  const result = evaluateReleaseEvidence(input);
  assert.equal(result.complete, false);
  assert.ok(result.missing.some((item) => item.includes("CI") && item.includes("pr-head-123")));
});

test("does not accept a failed or incomplete required workflow", () => {
  const input = structuredClone(completeEvidence);
  input.prWorkflowRuns[1].conclusion = "failure";
  input.prWorkflowRuns[2].status = "in_progress";
  const result = evaluateReleaseEvidence(input);
  assert.equal(result.complete, false);
  assert.equal(result.missing.length, 2);
});

test("does not complete before main CI and production deployment finish", () => {
  const input = structuredClone(completeEvidence);
  input.mainWorkflowRuns = [];
  input.deploymentWorkflowRuns = [];
  const result = evaluateReleaseEvidence(input);
  assert.equal(result.complete, false);
  assert.ok(result.missing.some((item) => item.includes("Main CI")));
  assert.ok(result.missing.some((item) => item.includes("Production deployment")));
});

test("does not accept main CI or deployment from another merge SHA or branch", () => {
  const input = structuredClone(completeEvidence);
  input.mainWorkflowRuns[0].head_sha = "other-merge";
  input.deploymentWorkflowRuns[0].head_branch = "feature";
  const result = evaluateReleaseEvidence(input);
  assert.equal(result.complete, false);
  assert.equal(result.missing.length, 2);
});

test("rejects unmerged PRs and malformed changed-file evidence", () => {
  const unmerged = evaluateReleaseEvidence({
    ...completeEvidence,
    pullRequest: { ...pullRequest, merged: false },
  });
  assert.equal(unmerged.complete, false);
  assert.match(unmerged.missing[0], /merged PR/);

  const malformed = evaluateReleaseEvidence({ ...completeEvidence, changedFiles: "not-an-array" });
  assert.equal(malformed.complete, false);
  assert.match(malformed.missing[0], /array of paths/);
});

test("blocks completion when any triggered optional PR workflow fails", () => {
  const input = structuredClone(completeEvidence);
  input.prWorkflowRuns.push(run("Validate UI Changes", "pr-head-123", "pull_request", 14));
  input.prWorkflowRuns.at(-1).conclusion = "failure";
  const result = evaluateReleaseEvidence(input);
  assert.equal(result.complete, false);
  assert.ok(result.missing.some((item) => item.includes("Validate UI Changes")));
});

test("allows optional path-filtered workflows to be skipped", () => {
  const input = structuredClone(completeEvidence);
  input.prWorkflowRuns.push({
    ...run("Validate UI Changes", "pr-head-123", "pull_request", 14),
    conclusion: "skipped",
  });
  const result = evaluateReleaseEvidence(input);
  assert.equal(result.complete, true);
});


test("does not accept a deployment without both successful production health gates", () => {
  const noSteps = structuredClone(completeEvidence);
  noSteps.deploymentWorkflowSteps = { run_id: 22, steps: [] };
  const missing = evaluateReleaseEvidence(noSteps);
  assert.equal(missing.complete, false);
  assert.ok(missing.missing.some((item) => item.includes("Verify deployed Worker health")));
  assert.ok(missing.missing.some((item) => item.includes("Smoke-test the deployed homepage")));

  const wrongRun = structuredClone(completeEvidence);
  wrongRun.deploymentWorkflowSteps.run_id = 99;
  assert.equal(evaluateReleaseEvidence(wrongRun).complete, false);

  const failedHomepage = structuredClone(completeEvidence);
  failedHomepage.deploymentWorkflowSteps.steps[1].conclusion = "failure";
  assert.equal(evaluateReleaseEvidence(failedHomepage).complete, false);
});


test("rejects successful-looking workflow evidence without verified run identifiers", () => {
  const missingPrRunId = structuredClone(completeEvidence);
  delete missingPrRunId.prWorkflowRuns[0].id;
  assert.equal(evaluateReleaseEvidence(missingPrRunId).complete, false);

  const missingMainRunNumber = structuredClone(completeEvidence);
  delete missingMainRunNumber.mainWorkflowRuns[0].run_number;
  assert.equal(evaluateReleaseEvidence(missingMainRunNumber).complete, false);

  const missingHealthStepNumber = structuredClone(completeEvidence);
  delete missingHealthStepNumber.deploymentWorkflowSteps.steps[0].number;
  assert.equal(evaluateReleaseEvidence(missingHealthStepNumber).complete, false);
});
