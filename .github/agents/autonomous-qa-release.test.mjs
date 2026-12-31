import test from "node:test";
import assert from "node:assert/strict";
import {
  createFailureFollowupTask,
  evaluateAcceptanceMatrix,
  evaluateProjectGoalCompletion,
  verifyCloudflareDeploymentHealth,
} from "./autonomous-qa-release.mjs";

test("evaluateAcceptanceMatrix passes only when every criterion has passing evidence", () => {
  const passing = evaluateAcceptanceMatrix({
    acceptanceCriteria: ["Health check returns ok", "Homepage renders hero"],
    testResults: [
      { criterion: "Health check returns ok", passed: true, testName: "health.test.ts", evidence: "HTTP 200 status ok" },
      { criterion: "Homepage renders hero", passed: true, testName: "home.test.tsx", evidence: "Rendered MY GAMING AI AGENT" },
    ],
  });
  assert.equal(passing.passed, true);
  assert.equal(passing.verifiedCount, 2);
  assert.equal(passing.missingCount, 0);
  assert.equal(passing.failedCount, 0);

  const missingEvidence = evaluateAcceptanceMatrix({
    acceptanceCriteria: ["Health check returns ok", "Homepage renders hero"],
    testResults: [
      { criterion: "Health check returns ok", passed: true, evidence: "" },
    ],
  });
  assert.equal(missingEvidence.passed, false);
  assert.equal(missingEvidence.missingCount, 2);
});

test("verifyCloudflareDeploymentHealth checks exact commit version and homepage markers", async () => {
  const mockFetch = async (url) => {
    if (url.endsWith("/health")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ status: "ok", version: "abc1234" }),
      };
    }
    return {
      ok: true,
      status: 200,
      headers: { get: (name) => (name.toLowerCase() === "content-type" ? "text/html; charset=utf-8" : null) },
      text: async () => "<!doctype html><html><body>MY GAMING AI AGENT PLAY WITH CREATE WITH AI.</body></html>",
    };
  };

  const verified = await verifyCloudflareDeploymentHealth({
    healthUrl: "https://example.workers.dev/health",
    homeUrl: "https://example.workers.dev/",
    expectedVersion: "abc1234",
    fetchImpl: mockFetch,
  });
  assert.equal(verified.verified, true);
  assert.equal(verified.versionMatched, true);
  assert.equal(verified.homeOk, true);

  const mismatch = await verifyCloudflareDeploymentHealth({
    healthUrl: "https://example.workers.dev/health",
    homeUrl: "https://example.workers.dev/",
    expectedVersion: "deadbeef",
    fetchImpl: mockFetch,
  });
  assert.equal(mismatch.verified, false);
  assert.equal(mismatch.versionMatched, false);
  assert.ok(mismatch.errors.some((err) => err.includes("deadbeef")));
});

test("createFailureFollowupTask preserves attempt count for quota waits and blocks exhausted failures", () => {
  const quotaTask = createFailureFollowupTask({
    stage: "qa",
    taskId: "my-feature",
    errorSummary: "429 rate limit exceeded",
    failureKind: "quota",
    attemptCount: 1,
    maxAttempts: 3,
    nowIso: "2026-12-19T12:00:00.000Z",
  });
  assert.equal(quotaTask.status, "queued");
  assert.equal(quotaTask.actionType, "quota_retry");
  assert.equal(quotaTask.consumes_attempt, false);
  assert.equal(quotaTask.attempt_count, 1);
  assert.ok(quotaTask.retry_after);

  const blockedTask = createFailureFollowupTask({
    stage: "deploy",
    taskId: "my-feature",
    errorSummary: "Health endpoint returned HTTP 503",
    failureKind: "runtime",
    attemptCount: 2,
    maxAttempts: 3,
    nowIso: "2026-12-19T12:00:00.000Z",
  });
  assert.equal(blockedTask.status, "blocked");
  assert.equal(blockedTask.actionType, "owner_blocker");
  assert.equal(blockedTask.requires_owner_review, true);
  assert.equal(blockedTask.retry_after, null);
});

test("evaluateProjectGoalCompletion refuses completion without full evidence", () => {
  const incomplete = evaluateProjectGoalCompletion({
    queue: { tasks: [{ id: "task-1", status: "completed" }, { id: "task-2", status: "queued" }] },
    acceptanceMatrix: { passed: true, total: 2 },
    releaseEvidence: { verified: false, reason: "Missing deploy run proof." },
    healthCheck: { verified: false, errors: ["Health check not yet run."] },
  });
  assert.equal(incomplete.goalCompleted, false);
  assert.equal(incomplete.status, "pending_evidence");
  assert.equal(incomplete.blockers.length, 3);

  const complete = evaluateProjectGoalCompletion({
    queue: { tasks: [{ id: "task-1", status: "completed" }] },
    acceptanceMatrix: { passed: true, total: 1 },
    releaseEvidence: { verified: true },
    healthCheck: { verified: true, healthOk: true, versionMatched: true, homeOk: true, errors: [] },
  });
  assert.equal(complete.goalCompleted, true);
  assert.equal(complete.status, "completed");
  assert.deepEqual(complete.blockers, []);
});
