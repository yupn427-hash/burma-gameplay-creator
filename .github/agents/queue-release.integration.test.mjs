import test from "node:test";
import assert from "node:assert/strict";
import { reconcileQueue } from "./reconcile-agent-queue.mjs";
import { validateTaskQueue } from "./task-queue.mjs";

const prHeadSha = "pr-head-123";
const mergeSha = "main-merge-456";
const issueComments = [{
  user: { login: "github-actions[bot]", type: "Bot" },
  body: "The isolated Agent Team opened a validated pull request: https://github.com/acme/repo/pull/99",
}];
const initialQueue = () => ({
  schema_version: 1,
  tasks: [{
    id: "release-gate-task",
    title: "Release gate integration",
    description: "Verify exact-SHA release evidence.",
    status: "awaiting_validation",
    priority: 50,
    dependencies: [],
    attempt_count: 1,
    created_at: "2026-12-05T00:00:00.000Z",
    retry_after: null,
    checkpoint: "Waiting for release evidence.",
    acceptance_criteria: ["PR and deployment evidence must match exact commit SHAs."],
    issue_url: "https://github.com/acme/repo/issues/42",
  }],
});
const workflowRun = (name, headSha, event, id, headBranch) => ({
  id,
  run_number: id,
  name,
  head_sha: headSha,
  event,
  head_branch: headBranch,
  ...(name === "Build and deploy to Cloudflare Workers"
    ? { path: ".github/workflows/deploy-cloudflare.yml" }
    : {}),
  status: "completed",
  conclusion: "success",
  created_at: "2026-12-05T01:00:00.000Z",
  updated_at: "2026-12-05T01:01:00.000Z",
});

function providers({ includeReleaseRuns }) {
  return {
    getIssueComments: async () => issueComments,
    getPullRequest: async () => ({
      merged: true,
      state: "closed",
      base: { ref: "main" },
      head: { sha: prHeadSha },
      merge_commit_sha: mergeSha,
    }),
    getPullRequestFiles: async () => ["src/lib/feature.ts"],
    getDeploymentWorkflowSteps: async (runId) => ({
      run_id: runId,
      steps: [
        { number: 8, name: "Verify deployed Worker health and version", status: "completed", conclusion: "success" },
        { number: 9, name: "Smoke-test the deployed homepage", status: "completed", conclusion: "success" },
      ],
    }),
    getWorkflowRuns: async (sha, event) => {
      if (event === "pull_request" && sha === prHeadSha) {
        return [
          workflowRun("CI", prHeadSha, "pull_request", 11),
          workflowRun("Browser E2E", prHeadSha, "pull_request", 12),
        ];
      }
      if (event === "push" && sha === mergeSha && includeReleaseRuns) {
        return [workflowRun("CI", mergeSha, "push", 21, "main")];
      }
      if (event === "workflow_dispatch" && sha === mergeSha && includeReleaseRuns) {
        return [workflowRun("Build and deploy to Cloudflare Workers", mergeSha, "workflow_dispatch", 22, "main")];
      }
      return [];
    },
  };
}

test("resumes a merged task from awaiting_validation to completed only after exact-SHA release gates pass", async () => {
  const queue = initialQueue();
  const first = await reconcileQueue(queue, {
    ...providers({ includeReleaseRuns: false }),
    roadmapMarkdown: "",
    now: Date.parse("2026-12-05T02:00:00.000Z"),
  });
  assert.equal(first.queue.tasks[0].status, "awaiting_validation");
  assert.ok(first.queue.tasks[0].release_evidence_pending.some((item) => item.includes("Main CI")));
  assert.ok(first.queue.tasks[0].release_evidence_pending.some((item) => item.includes("Production deployment")));
  assert.equal(first.queue.tasks[0].release_evidence, undefined);
  assert.doesNotThrow(() => validateTaskQueue(first.queue));

  const second = await reconcileQueue(first.queue, {
    ...providers({ includeReleaseRuns: true }),
    roadmapMarkdown: "",
    now: Date.parse("2026-12-05T03:00:00.000Z"),
  });
  const completed = second.queue.tasks[0];
  assert.equal(completed.status, "completed");
  assert.equal(completed.completion_version, 2);
  assert.equal(completed.commit_sha, mergeSha);
  assert.equal(completed.release_evidence.pr_head_sha, prHeadSha);
  assert.equal(completed.release_evidence.merge_commit_sha, mergeSha);
  assert.equal(completed.release_evidence.main_ci_run_id, 21);
  assert.equal(completed.release_evidence.deployment_run_id, 22);
  assert.equal(completed.release_evidence.deployment_conclusion, "success");
  assert.deepEqual(completed.release_evidence.deployment_health_steps, {
    worker_health: { number: 8, conclusion: "success" },
    homepage_smoke: { number: 9, conclusion: "success" },
  });
  assert.equal(completed.release_evidence_pending, undefined);
  assert.doesNotThrow(() => validateTaskQueue(second.queue));
});

test("does not complete a merged task when required PR evidence belongs to another commit", async () => {
  const queue = initialQueue();
  const result = await reconcileQueue(queue, {
    ...providers({ includeReleaseRuns: true }),
    getWorkflowRuns: async (sha, event) => {
      const runs = await providers({ includeReleaseRuns: true }).getWorkflowRuns(sha, event);
      return event === "pull_request"
        ? runs.map((run) => ({ ...run, head_sha: "stale-pr-head" }))
        : runs;
    },
    roadmapMarkdown: "",
    now: Date.parse("2026-12-05T02:00:00.000Z"),
  });
  assert.equal(result.queue.tasks[0].status, "awaiting_validation");
  assert.ok(result.queue.tasks[0].release_evidence_pending.some((item) => item.includes(prHeadSha)));
  assert.equal(result.queue.tasks[0].completion_version, undefined);
});
