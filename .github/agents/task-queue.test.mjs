import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildQueueDiagnostics, validateTaskQueue } from "./task-queue.mjs";

const SCRIPT = fileURLToPath(new URL("./task-queue.mjs", import.meta.url));
const baseTask = (id, extra = {}) => ({
  id, title: id, description: "test", status: "queued", priority: 1,
  dependencies: [], attempt_count: 0, created_at: "2026-12-01T00:00:00.000Z",
  retry_after: null, checkpoint: "initial", acceptance_criteria: ["works"], ...extra,
});
async function fixture(tasks) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "agent-queue-"));
  await fs.mkdir(path.join(root, ".github/agents"), { recursive: true });
  await fs.writeFile(path.join(root, ".github/agents/tasks.json"), JSON.stringify({ schema_version: 1, tasks }));
  await fs.writeFile(path.join(root, ".github/agents/state.json"), JSON.stringify({ schema_version: 1 }));
  return root;
}
function run(root, ...args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, GITHUB_REPOSITORY: "acme/repo" },
  });
}
function runAsync(root, ...args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], {
      cwd: root,
      env: { ...process.env, GITHUB_REPOSITORY: "acme/repo" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
    child.once("error", reject);
    child.once("close", (status, signal) => resolve({ status, signal, stdout, stderr }));
  });
}
async function readQueue(root) {
  return JSON.parse(await fs.readFile(path.join(root, ".github/agents/tasks.json"), "utf8"));
}
async function readState(root) {
  return JSON.parse(await fs.readFile(path.join(root, ".github/agents/state.json"), "utf8"));
}
test("does not claim cancelled tasks even when they have the highest priority", async (t) => {
  const root = await fixture([
    baseTask("cancelled-high", { status: "cancelled", priority: 100 }),
    baseTask("queued-low", { priority: 1 }),
  ]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const result = run(root, "claim");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout.trim()).task.id, "queued-low");
  assert.equal((await readQueue(root)).tasks[0].status, "cancelled");
});

test("claims the highest-priority task whose dependencies are complete", async (t) => {
  const root = await fixture([
    baseTask("parent-task", { status: "completed" }),
    baseTask("waiting-parent"),
    baseTask("blocked-child", { priority: 100, dependencies: ["waiting-parent"] }),
    baseTask("ready-low", { priority: 5, dependencies: ["parent-task"] }),
    baseTask("ready-high", { priority: 20 }),
  ]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const result = run(root, "claim");
  assert.equal(result.status, 0, result.stderr);
  const parsed = JSON.parse(result.stdout.trim());
  assert.equal(parsed.claimed, true);
  assert.equal(parsed.task.id, "ready-high");
  assert.equal((await readQueue(root)).tasks.find((x) => x.id === "ready-high").attempt_count, 1);
  const state = await readState(root);
  assert.equal(state.active_task, "ready-high");
  assert.equal(state.status, "executing");
  assert.match(state.last_checkpoint.summary, /Claimed task ready-high/);
  await assert.rejects(
    fs.access(path.join(root, ".github/agents/.queue-state-restore-journal.json")),
    { code: "ENOENT" },
  );
});
test("links a dispatcher issue through atomic queue-state persistence and refuses replacement", async (t) => {
  const root = await fixture([baseTask("linkable-task", { status: "in_progress", attempt_count: 1 })]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const url = "https://github.com/acme/repo/issues/42";
  const linked = run(root, "link-issue", "linkable-task", "url=" + url);
  assert.equal(linked.status, 0, linked.stderr);
  const queue = await readQueue(root);
  const task = queue.tasks[0];
  assert.equal(task.issue_url, url);
  assert.match(task.checkpoint, /durable task issue/);
  const state = await readState(root);
  assert.equal(state.active_task, "linkable-task");
  assert.equal(state.status, "executing");

  const repeated = run(root, "link-issue", "linkable-task", "url=" + url);
  assert.equal(repeated.status, 0, repeated.stderr);
  const replacement = run(root, "link-issue", "linkable-task", "url=https://github.com/acme/repo/issues/43");
  assert.notEqual(replacement.status, 0);
  assert.match(replacement.stderr, /different issue/);
  assert.equal((await readQueue(root)).tasks[0].issue_url, url);
});

test("rejects issue links outside the current repository", async (t) => {
  const root = await fixture([baseTask("linkable-task", { status: "in_progress", attempt_count: 1 })]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const result = run(root, "link-issue", "linkable-task", "url=https://github.com/other/repo/issues/42");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /canonical issue/);
  assert.equal((await readQueue(root)).tasks[0].issue_url, undefined);
});

test("prevents duplicate concurrent claims for the same ready task", async (t) => {
  const root = await fixture([baseTask("single-ready-task")]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const results = await Promise.all([
    runAsync(root, "claim"),
    runAsync(root, "claim"),
  ]);
  const claimed = results
    .filter((result) => result.status === 0 && result.stdout.trim())
    .map((result) => JSON.parse(result.stdout.trim()))
    .filter((result) => result.claimed === true);
  assert.equal(claimed.length, 1);
  const task = (await readQueue(root)).tasks[0];
  assert.equal(task.status, "in_progress");
  assert.equal(task.attempt_count, 1);
});

test("does not claim tasks with unfinished dependencies", async (t) => {
  const root = await fixture([baseTask("parent-task"), baseTask("child-task", { dependencies: ["parent-task"] })]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const result = run(root, "claim");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout.trim()).claimed, true);
  const second = run(root, "claim");
  assert.equal(JSON.parse(second.stdout.trim()).claimed, false);
});
test("rejects direct task completion even when an arbitrary evidence string is supplied", async (t) => {
  const root = await fixture([baseTask("evidence-task")]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  assert.equal(run(root, "claim").status, 0);
  const rejected = run(root, "complete", "evidence-task", "evidence=commit-abc123");
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /only verified release reconciliation may complete a task/);
  const task = (await readQueue(root)).tasks[0];
  assert.equal(task.status, "in_progress");
  assert.equal(task.evidence, undefined);
});

test("requires exact verified release evidence for newly completed issue-backed tasks", () => {
  const task = baseTask("released-task", {
    status: "completed",
    issue_url: "https://github.com/acme/repo/issues/42",
    pr_url: "https://github.com/acme/repo/pull/42",
    commit_sha: "merge-456",
    completed_at: "2026-12-05T00:00:00.000Z",
    evidence: "Merged PR #42",
  });
  assert.throws(
    () => validateTaskQueue({ schema_version: 1, tasks: [task] }),
    /missing verified release evidence/,
  );
  const verified = {
    ...task,
    completion_version: 2,
    release_evidence: {
      schema_version: 1,
      pr_head_sha: "pr-head-123",
      merge_commit_sha: "merge-456",
      pr_workflows: {
        CI: { run_id: 1, run_number: 1, head_sha: "pr-head-123" },
        "Browser E2E": { run_id: 2, run_number: 2, head_sha: "pr-head-123" },
      },
      main_ci_run_id: 3,
      deployment_run_id: 4,
      deployment_conclusion: "success",
      deployment_health_steps: {
        worker_health: { number: 8, conclusion: "success" },
        homepage_smoke: { number: 9, conclusion: "success" },
      },
    },
  };
  assert.doesNotThrow(() => validateTaskQueue({ schema_version: 1, tasks: [verified] }));
  assert.throws(
    () => validateTaskQueue({ schema_version: 1, tasks: [{
      ...verified,
      release_evidence: { ...verified.release_evidence, deployment_conclusion: "failure" },
    }] }),
    /missing verified release evidence/,
  );
});
test("applies bounded retry backoff and blocks after the maximum attempts", async (t) => {
  const root = await fixture([baseTask("retry-task", { attempt_count: 4, status: "in_progress" })]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const result = run(root, "retry", "retry-task", "error=quota exhausted");
  assert.equal(result.status, 0, result.stderr);
  const task = (await readQueue(root)).tasks[0];
  assert.equal(task.status, "blocked");
  assert.equal(task.retry_after, null);
  assert.match(task.blocked_reason, /Maximum automatic attempts reached/);
});
test("releases a verified unstarted attempt without consuming its attempt budget", async (t) => {
  const root = await fixture([baseTask("release-task", {
    status: "in_progress",
    attempt_count: 1,
    claimed_by: "github-actions:12345",
    started_at: "2026-12-09T15:00:00.000Z",
    updated_at: "2026-12-09T15:00:00.000Z",
  })]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const result = run(root, "release-unstarted", "release-task", "run_id=12345", "reason=Agent generation was skipped before implementation.");
  assert.equal(result.status, 0, result.stderr);
  const task = (await readQueue(root)).tasks[0];
  assert.equal(task.status, "queued");
  assert.equal(task.attempt_count, 0);
  assert.equal(task.retry_after, null);
  assert.equal(task.claimed_by, undefined);
  assert.equal(task.started_at, undefined);
  assert.match(task.checkpoint, /Agent generation was skipped/);
  const state = await readState(root);
  assert.equal(state.active_task, null);
  assert.equal(state.status, "queued");
});

test("releases a retry-wait task when the verified prior run never reached model generation", async (t) => {
  const root = await fixture([baseTask("retry-task", {
    status: "retry_wait",
    attempt_count: 1,
    claimed_by: "github-actions:67890",
    started_at: "2026-12-09T15:00:00.000Z",
    retry_after: "2026-12-09T17:00:00.000Z",
    last_error: "Context provenance failed before model generation.",
    failure_kind: "unknown_error",
  })]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const result = run(root, "release-unstarted", "retry-task", "run_id=67890", "reason=Verified prior run skipped model generation.");
  assert.equal(result.status, 0, result.stderr);
  const task = (await readQueue(root)).tasks[0];
  assert.equal(task.status, "queued");
  assert.equal(task.attempt_count, 0);
  assert.equal(task.retry_after, null);
  assert.equal(task.claimed_by, undefined);
  assert.equal(task.failure_kind, undefined);
  assert.match(task.checkpoint, /Verified prior run skipped model generation/);
});

test("releases a blocked task only through the verified unstarted-attempt command", async (t) => {
  const root = await fixture([baseTask("blocked-context-task", {
    status: "blocked",
    attempt_count: 1,
    claimed_by: "github-actions:98765",
    started_at: "2026-12-09T15:45:00.000Z",
    retry_after: null,
    blocked_reason: "Non-retryable provider failure: required context exceeded the complete-file limit.",
    last_error: "Required task context file exceeds the complete-file context limit.",
    failure_kind: "provider_error",
  })]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const result = run(root, "release-unstarted", "blocked-context-task", "run_id=98765", "reason=Verified no provider call occurred.");
  assert.equal(result.status, 0, result.stderr);
  const task = (await readQueue(root)).tasks[0];
  assert.equal(task.status, "queued");
  assert.equal(task.attempt_count, 0);
  assert.equal(task.retry_after, null);
  assert.equal(task.blocked_reason, undefined);
  assert.equal(task.failure_kind, undefined);
  assert.match(task.checkpoint, /Verified no provider call occurred/);
});

test("refuses to release a task claimed by a different run or with implementation evidence", async (t) => {
  const root = await fixture([baseTask("protected-task", {
    status: "in_progress",
    attempt_count: 1,
    claimed_by: "github-actions:12345",
    pr_url: "https://github.com/acme/repo/pull/9",
  })]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const wrongRun = run(root, "release-unstarted", "protected-task", "run_id=54321");
  assert.notEqual(wrongRun.status, 0);
  assert.match(wrongRun.stderr, /claim does not match/);
  const evidence = run(root, "release-unstarted", "protected-task", "run_id=12345");
  assert.notEqual(evidence.status, 0);
  assert.match(evidence.stderr, /implementation or release evidence/);
  const task = (await readQueue(root)).tasks[0];
  assert.equal(task.status, "in_progress");
  assert.equal(task.attempt_count, 1);
});

test("recovers stale in-progress tasks with exponential backoff and does not reclaim immediately", async (t) => {
  const root = await fixture([baseTask("stale-task", { status: "in_progress", attempt_count: 1, updated_at: "2000-01-01T00:00:00.000Z" })]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const result = run(root, "recover-stale");
  assert.equal(result.status, 0, result.stderr);
  const task = (await readQueue(root)).tasks[0];
  assert.equal(task.status, "retry_wait");
  assert.equal(task.claimed_by, undefined);
  assert.ok(Date.parse(task.retry_after) > Date.now());
  assert.match(task.last_error, /Recovered stale/);
  assert.match(task.checkpoint, /^initial/);
  assert.match(task.checkpoint, /Recovery: interrupted work/);
  assert.match(task.checkpoint, /exponential backoff/);
  const claim = run(root, "claim");
  assert.equal(JSON.parse(claim.stdout.trim()).claimed, false);
});

test("blocks stale tasks that already exhausted the automatic attempt budget", async (t) => {
  const root = await fixture([baseTask("stale-exhausted", { status: "in_progress", attempt_count: 4, updated_at: "2000-01-01T00:00:00.000Z" })]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const result = run(root, "recover-stale");
  assert.equal(result.status, 0, result.stderr);
  const task = (await readQueue(root)).tasks[0];
  assert.equal(task.status, "blocked");
  assert.equal(task.retry_after, null);
  assert.match(task.blocked_reason, /Maximum automatic attempts reached/);
});

test("rejects dependency cycles before claiming work", async (t) => {
  const root = await fixture([
    baseTask("cycle-alpha", { dependencies: ["cycle-bravo"] }),
    baseTask("cycle-bravo", { dependencies: ["cycle-alpha"] }),
  ]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const result = run(root, "claim");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Dependency cycle detected/);
});
test("rejects self and duplicate dependencies", async (t) => {
  const selfRoot = await fixture([baseTask("self-task", { dependencies: ["self-task"] })]);
  t.after(() => fs.rm(selfRoot, { recursive: true, force: true }));
  const selfResult = run(selfRoot, "claim");
  assert.notEqual(selfResult.status, 0);
  assert.match(selfResult.stderr, /cannot depend on itself/);

  const duplicateRoot = await fixture([
    baseTask("parent-task"),
    baseTask("child-task", { dependencies: ["parent-task", "parent-task"] }),
  ]);
  t.after(() => fs.rm(duplicateRoot, { recursive: true, force: true }));
  const duplicateResult = run(duplicateRoot, "claim");
  assert.notEqual(duplicateResult.status, 0);
  assert.match(duplicateResult.stderr, /Duplicate dependency/);
});
test("reclaims an abandoned stale lock", async (t) => {
  const root = await fixture([baseTask("after-stale-lock")]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const lock = path.join(root, ".github/agents/.task-queue.lock");
  await fs.writeFile(lock, JSON.stringify({ pid: 999999, started_at: "2000-01-01T00:00:00.000Z" }));
  const old = new Date("2000-01-01T00:00:00.000Z");
  await fs.utimes(lock, old, old);
  const result = run(root, "claim");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout.trim()).task.id, "after-stale-lock");
  await assert.rejects(fs.access(lock), { code: "ENOENT" });
});

test("does not steal a fresh queue lock", async (t) => {
  const root = await fixture([baseTask("fresh-lock-task")]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const lock = path.join(root, ".github/agents/.task-queue.lock");
  await fs.writeFile(lock, JSON.stringify({ pid: process.pid, started_at: new Date().toISOString() }));
  const result = run(root, "claim");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /locked by another run/);
  assert.equal(JSON.parse(await fs.readFile(lock, "utf8")).pid, process.pid);
});

test("fails closed on a corrupt queue/state recovery journal and releases the queue lock", async (t) => {
  const root = await fixture([baseTask("journal-protected-task")]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const journal = path.join(root, ".github/agents/.queue-state-restore-journal.json");
  await fs.writeFile(journal, "{not-json");
  const result = run(root, "claim");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /recovery journal is not valid JSON/);
  assert.equal((await readQueue(root)).tasks[0].status, "queued");
  await assert.rejects(
    fs.access(path.join(root, ".github/agents/.task-queue.lock")),
    { code: "ENOENT" },
  );
});

test("validates optional file estimates and definition-of-done metadata", () => {
  const task = baseTask("metadata-task", {
    estimated_files: 3,
    definition_of_done: ["Focused tests pass", "No security regression"],
  });
  assert.doesNotThrow(() => validateTaskQueue({ schema_version: 1, tasks: [task] }));

  assert.throws(
    () => validateTaskQueue({ schema_version: 1, tasks: [{ ...task, estimated_files: 6 }] }),
    /Invalid estimated_files/,
  );
  assert.throws(
    () => validateTaskQueue({ schema_version: 1, tasks: [{ ...task, definition_of_done: [] }] }),
    /Invalid definition_of_done/,
  );
  assert.throws(
    () => validateTaskQueue({ schema_version: 1, tasks: [{ ...task, definition_of_done: ["valid", "valid", "valid", "valid", "valid", "valid", "valid", "valid", "too many"] }] }),
    /Invalid definition_of_done/,
  );
});

test("requires definition of done for goal-plan and Chief-approved proposal tasks", () => {
  const base = baseTask("planned-task");
  assert.doesNotThrow(() => validateTaskQueue({ schema_version: 1, tasks: [{ ...base, goal_id: "legacy-goal" }] }));
  assert.throws(
    () => validateTaskQueue({ schema_version: 1, tasks: [{ ...base, source_proposal_id: "proposal-one" }] }),
    /Missing definition_of_done/,
  );
  assert.doesNotThrow(() => validateTaskQueue({ schema_version: 1, tasks: [{
    ...base, goal_id: "goal-one", definition_of_done: ["Focused tests pass"],
  }] }));
});

test("preserves the existing checkpoint when a transition has no new checkpoint", async (t) => {
  const root = await fixture([baseTask("resume-task", {
    checkpoint: "Developer completed the implementation draft; focused tests are next.",
  })]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  assert.equal(run(root, "claim").status, 0);
  const result = run(root, "awaiting-validation", "resume-task", "pr_url=https://github.com/example/repo/pull/1");
  assert.equal(result.status, 0, result.stderr);
  const task = (await readQueue(root)).tasks[0];
  assert.equal(task.status, "awaiting_validation");
  assert.equal(task.checkpoint, "Developer completed the implementation draft; focused tests are next.");
});

test("appends a new checkpoint without discarding prior execution context", async (t) => {
  const root = await fixture([baseTask("append-task", {
    checkpoint: "Research completed; implementation touched only the approved module.",
  })]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  assert.equal(run(root, "claim").status, 0);
  const result = run(root, "awaiting-validation", "append-task",
    "pr_url=https://github.com/example/repo/pull/2",
    "checkpoint=Focused tests passed; PR is ready for independent review.");
  assert.equal(result.status, 0, result.stderr);
  const task = (await readQueue(root)).tasks[0];
  assert.match(task.checkpoint, /Research completed/);
  assert.match(task.checkpoint, /Focused tests passed/);
});

test("keeps the complete prior checkpoint when the 2000-character limit is reached", async (t) => {
  const checkpoint = "P".repeat(2000);
  const root = await fixture([baseTask("full-checkpoint-task", { checkpoint })]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  assert.equal(run(root, "claim").status, 0);
  const result = run(root, "awaiting-validation", "full-checkpoint-task",
    "pr_url=https://github.com/example/repo/pull/3",
    "checkpoint=New recovery note must not erase the existing checkpoint.");
  assert.equal(result.status, 0, result.stderr);
  const task = (await readQueue(root)).tasks[0];
  assert.equal(task.checkpoint, checkpoint);
  assert.equal(task.checkpoint.length, 2000);
});

test("truncates only the appended checkpoint when the combined value exceeds the limit", async (t) => {
  const checkpoint = "P".repeat(1990);
  const root = await fixture([baseTask("bounded-checkpoint-task", { checkpoint })]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  assert.equal(run(root, "claim").status, 0);
  const result = run(root, "awaiting-validation", "bounded-checkpoint-task",
    "pr_url=https://github.com/example/repo/pull/4",
    "checkpoint=New progress note.");
  assert.equal(result.status, 0, result.stderr);
  const task = (await readQueue(root)).tasks[0];
  assert.ok(task.checkpoint.startsWith(checkpoint));
  assert.equal(task.checkpoint.length, 2000);
});


test("accepts no-op completion only with validated evidence bound to the exact task, issue, base SHA and attempt", () => {
  const baseSha = "a".repeat(40);
  const task = baseTask("no-op-task", {
    status: "completed",
    issue_url: "https://github.com/acme/repo/issues/42",
    commit_sha: baseSha,
    attempt_count: 1,
    completed_at: "2026-12-06T00:00:00.000Z",
    completion_version: 3,
    no_op_evidence: {
      schema_version: 1,
      outcome: "no_changes",
      task_id: "no-op-task",
      issue_number: 42,
      task_attempt: 1,
      base_sha: baseSha,
      run_id: 123,
      run_attempt: 1,
      acceptance_criteria: ["The requested behavior is already implemented."],
      no_change_evidence: [{
        criterion: "The requested behavior is already implemented.",
        rationale: "The implementation and regression test exist on main.",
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
        tests: {
          build: "success",
          typecheck: "success",
          lint: "success",
          app_tests: "success",
          agent_tests: "success",
          security_scan: "success",
        },
      },
    },
  });
  assert.doesNotThrow(() => validateTaskQueue({ schema_version: 1, tasks: [task] }));
  assert.throws(() => validateTaskQueue({ schema_version: 1, tasks: [{
    ...task,
    no_op_evidence: { ...task.no_op_evidence, issue_number: 43 },
  }] }), /mismatched task, issue, commit or attempt evidence/);
  assert.throws(() => validateTaskQueue({ schema_version: 1, tasks: [{
    ...task,
    no_op_evidence: { ...task.no_op_evidence, validation: null },
  }] }), /invalid evidence/);
});


test("recovers a verified failed Agent Team run with bounded backoff from run completion", async (t) => {
  const completedAt = new Date(Date.now() - 3 * 60 * 60_000).toISOString();
  const startedAt = new Date(Date.parse(completedAt) - 10 * 60_000).toISOString();
  const root = await fixture([baseTask("failed-agent-task", {
    status: "in_progress",
    attempt_count: 1,
    issue_url: "https://github.com/acme/repo/issues/42",
    claimed_by: "github-actions:12345",
    started_at: startedAt,
    updated_at: startedAt,
  })]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const result = run(root, "recover-failed-run", "failed-agent-task",
    "run_id=12345",
    "completed_at=" + completedAt,
    "reason=Verified QA review failed after successful generation.");
  assert.equal(result.status, 0, result.stderr);
  const task = (await readQueue(root)).tasks[0];
  assert.equal(task.status, "retry_wait");
  assert.equal(task.attempt_count, 1);
  assert.equal(task.claimed_by, undefined);
  assert.equal(task.failure_kind, "workflow_error");
  assert.equal(task.retry_after, new Date(Date.parse(completedAt) + 2 * 60 * 60_000).toISOString());
  assert.ok(Date.parse(task.retry_after) < Date.now());
  assert.match(task.checkpoint, /verified Agent Team run 12345 failed after generation/);
  const state = await readState(root);
  assert.equal(state.active_task, null);
  assert.equal(state.status, "queued");
});

test("refuses failed-run recovery for a mismatched run, missing issue or implementation evidence", async (t) => {
  const startedAt = new Date(Date.now() - 60 * 60_000).toISOString();
  const completedAt = new Date(Date.now() - 30 * 60_000).toISOString();
  const root = await fixture([baseTask("protected-failed-task", {
    status: "in_progress",
    attempt_count: 1,
    issue_url: "https://github.com/acme/repo/issues/42",
    claimed_by: "github-actions:12345",
    started_at: startedAt,
    updated_at: startedAt,
  })]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const wrongRun = run(root, "recover-failed-run", "protected-failed-task",
    "run_id=54321", "completed_at=" + completedAt, "reason=Verified failure.");
  assert.notEqual(wrongRun.status, 0);
  assert.match(wrongRun.stderr, /claim does not match/);
  const missingIssue = await readQueue(root);
  missingIssue.tasks[0].issue_url = undefined;
  await fs.writeFile(path.join(root, ".github/agents/tasks.json"), JSON.stringify(missingIssue));
  const noIssue = run(root, "recover-failed-run", "protected-failed-task",
    "run_id=12345", "completed_at=" + completedAt, "reason=Verified failure.");
  assert.notEqual(noIssue.status, 0);
  assert.match(noIssue.stderr, /canonical issue URL/);
  const withEvidence = await readQueue(root);
  withEvidence.tasks[0].issue_url = "https://github.com/acme/repo/issues/42";
  withEvidence.tasks[0].pr_url = "https://github.com/acme/repo/pull/9";
  await fs.writeFile(path.join(root, ".github/agents/tasks.json"), JSON.stringify(withEvidence));
  const evidence = run(root, "recover-failed-run", "protected-failed-task",
    "run_id=12345", "completed_at=" + completedAt, "reason=Verified failure.");
  assert.notEqual(evidence.status, 0);
  assert.match(evidence.stderr, /implementation or release evidence/);
  assert.equal((await readQueue(root)).tasks[0].status, "in_progress");
});

test("blocks failed-run recovery when the bounded attempt budget is exhausted", async (t) => {
  const completedAt = new Date(Date.now() - 60 * 60_000).toISOString();
  const startedAt = new Date(Date.parse(completedAt) - 10 * 60_000).toISOString();
  const root = await fixture([baseTask("exhausted-failed-task", {
    status: "in_progress",
    attempt_count: 4,
    issue_url: "https://github.com/acme/repo/issues/42",
    claimed_by: "github-actions:98765",
    started_at: startedAt,
    updated_at: startedAt,
  })]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const result = run(root, "recover-failed-run", "exhausted-failed-task",
    "run_id=98765", "completed_at=" + completedAt, "reason=Verified QA failure.");
  assert.equal(result.status, 0, result.stderr);
  const task = (await readQueue(root)).tasks[0];
  assert.equal(task.status, "blocked");
  assert.equal(task.retry_after, null);
  assert.equal(task.claimed_by, undefined);
  assert.match(task.blocked_reason, /Maximum automatic attempts reached/);
});


test("stale recovery is a no-op for fresh and terminal tasks", async (t) => {
  const recent = new Date().toISOString();
  const root = await fixture([
    baseTask("fresh-running", { status: "in_progress", attempt_count: 1, updated_at: recent, claimed_by: "github-actions:100" }),
    baseTask("cancelled-task", { status: "cancelled", attempt_count: 1, updated_at: "2000-01-01T00:00:00.000Z" }),
    baseTask("blocked-task", { status: "blocked", attempt_count: 4, updated_at: "2000-01-01T00:00:00.000Z" }),
    baseTask("validation-task", { status: "awaiting_validation", attempt_count: 1, updated_at: "2000-01-01T00:00:00.000Z" }),
  ]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const result = run(root, "recover-stale");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout.trim()), { recovered: 0, task_ids: [] });
  const queue = await readQueue(root);
  assert.equal(queue.tasks.find((task) => task.id === "fresh-running").status, "in_progress");
  assert.equal(queue.tasks.find((task) => task.id === "fresh-running").claimed_by, "github-actions:100");
  assert.equal(queue.tasks.find((task) => task.id === "cancelled-task").status, "cancelled");
  assert.equal(queue.tasks.find((task) => task.id === "blocked-task").status, "blocked");
  assert.equal(queue.tasks.find((task) => task.id === "validation-task").status, "awaiting_validation");
});

test("queue diagnostics explain dependency statuses without mutating the queue", () => {
  const queue = {
    schema_version: 1,
    tasks: [
      baseTask("parent-wait", { status: "blocked" }),
      baseTask("parent-cancel", { status: "cancelled" }),
      baseTask("child-queued", { dependencies: ["parent-wait", "parent-cancel"] }),
      baseTask("retry-later", { status: "retry_wait", retry_after: "2099-01-01T00:00:00.000Z" }),
      baseTask("ready-task"),
    ],
  };
  const diagnostics = buildQueueDiagnostics(queue, Date.parse("2026-12-23T00:00:00.000Z"));
  assert.equal(diagnostics.ready_count, 1);
  assert.equal(diagnostics.candidate_count, 3);
  const child = diagnostics.candidates.find((candidate) => candidate.id === "child-queued");
  assert.deepEqual(child.reasons, [{
    type: "dependencies",
    tasks: [
      { id: "parent-wait", status: "blocked" },
      { id: "parent-cancel", status: "cancelled" },
    ],
  }]);
  const retry = diagnostics.candidates.find((candidate) => candidate.id === "retry-later");
  assert.equal(retry.reasons[0].type, "retry_window");
  assert.equal(queue.tasks.find((task) => task.id === "parent-cancel").status, "cancelled");
});


test("stale recovery blocks rather than retries a task that already has implementation evidence", async (t) => {
  const root = await fixture([baseTask("stale-with-pr", {
    status: "in_progress",
    attempt_count: 1,
    updated_at: "2000-01-01T00:00:00.000Z",
    claimed_by: "github-actions:54321",
    pr_url: "https://github.com/acme/repo/pull/42",
    commit_sha: "abc123",
    checkpoint: "implementation checkpoint",
  })]);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const result = run(root, "recover-stale");
  assert.equal(result.status, 0, result.stderr);
  const task = (await readQueue(root)).tasks[0];
  assert.equal(task.status, "blocked");
  assert.equal(task.retry_after, null);
  assert.equal(task.pr_url, "https://github.com/acme/repo/pull/42");
  assert.equal(task.commit_sha, "abc123");
  assert.equal(task.claimed_by, undefined);
  assert.match(task.blocked_reason, /owner validation is required/);
  assert.match(task.checkpoint, /automatic retry was withheld/);
});
