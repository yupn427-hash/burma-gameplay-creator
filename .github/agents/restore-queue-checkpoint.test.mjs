import test from "node:test";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  normalizeLegacyCompletedTasks,
  normalizeQueueDefaults,
  mergeQueueCheckpointWithSeed,
  prepareQueueCheckpoint,
  recoverQueueStatePair,
  restoreQueueCheckpoint,
  selectLatestTrustedCheckpoint,
  serializeQueueCheckpoint,
  writeQueueStatePair,
} from "./restore-queue-checkpoint.mjs";
import { validateTaskQueue } from "./task-queue.mjs";

const NOW = Date.parse("2026-12-03T00:00:00.000Z");
const queue = { schema_version: 1, updated_at: "2026-12-02T00:00:00.000Z", tasks: [] };
const legacyState = {
  schema_version: 1,
  quota: {
    policy: "free-tier-only",
    daily_exhaustion: "persist-checkpoint-and-resume-on-next-scheduled-run",
    monthly_exhaustion: "wait-for-provider-reset-without-paid-fallback",
    last_error: null,
    retry_after: null,
  },
};

function comment(payload, { login = "github-actions[bot]", type = "Bot", id = 1 } = {}) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64");
  return { id, user: { login, type }, body: "<!-- agent-queue-state-v1:" + encoded + " -->" };
}

function saved(state = legacyState, savedQueue = queue) {
  return { schema_version: 1, queue: savedQueue, state };
}

function compressedComment(payload, { login = "github-actions[bot]", type = "Bot", id = 1 } = {}) {
  const compressed = gzipSync(Buffer.from(JSON.stringify(payload), "utf8"), { level: 9 });
  const digest = createHash("sha256").update(compressed).digest("hex");
  const encoded = compressed.toString("base64");
  return {
    id,
    user: { login, type },
    body: "<!-- agent-queue-state-v2:" + digest + ":" + encoded + " -->",
  };
}

test("selects only the latest checkpoint authored by the trusted GitHub Actions bot", () => {
  const first = comment(saved(), { id: 1 });
  const forged = comment(saved({ schema_version: 1, quota: { policy: "paid" } }), { login: "attacker", type: "User", id: 2 });
  const impostor = comment(saved(), { login: "github-actions[bot]", type: "User", id: 3 });
  const latest = comment(saved(), { id: 4 });
  assert.equal(selectLatestTrustedCheckpoint([[first, forged], [impostor, latest]]).id, 4);
});

test("uses repository seed files when no trusted checkpoint exists", () => {
  assert.equal(prepareQueueCheckpoint([
    comment(saved(), { login: "someone-else", type: "User" }),
  ]), null);
});

test("normalizes missing retry_after fields before strict durable queue validation", () => {
  const task = {
    id: "restored-queue-task",
    title: "Restored queue task",
    description: "A queued task from a checkpoint that omitted the nullable retry field.",
    status: "queued",
    priority: 10,
    dependencies: [],
    attempt_count: 0,
    created_at: "2026-12-02T00:00:00.000Z",
    checkpoint: "Ready for dispatch.",
    acceptance_criteria: ["The task can be safely claimed."]
  };
  const savedQueue = { schema_version: 1, updated_at: "2026-12-02T00:00:00.000Z", tasks: [task] };
  const prepared = prepareQueueCheckpoint([compressedComment(saved(legacyState, savedQueue))], { now: NOW });
  assert.equal(prepared.queue.tasks[0].retry_after, null);
  assert.equal(prepared.queue.updated_at, new Date(NOW).toISOString());
  assert.doesNotThrow(() => validateTaskQueue(prepared.queue));
});

test("serializes a bounded SHA-256-verified checkpoint that round-trips through restore", () => {
  const originalQueue = structuredClone(queue);
  const marker = serializeQueueCheckpoint(queue, legacyState, { now: NOW });
  assert.match(marker, /^<!-- agent-queue-state-v2:[a-f0-9]{64}:[A-Za-z0-9+/]+={0,2} -->$/);
  assert.ok(marker.length <= 60000);
  assert.deepEqual(queue, originalQueue);

  const prepared = prepareQueueCheckpoint([{
    id: 99,
    user: { login: "github-actions[bot]", type: "Bot" },
    body: marker,
  }], { now: NOW });
  assert.deepEqual(prepared.queue, queue);
  assert.equal(prepared.state.resources.policy, "free-tier-only");
  assert.equal(prepared.state.quota.policy, "free-tier-only");
});

test("rejects invalid queue or resource state before serializing a checkpoint", () => {
  assert.throws(
    () => serializeQueueCheckpoint({ schema_version: 1, tasks: [{ id: "invalid" }] }, legacyState, { now: NOW }),
    /Invalid title/i,
  );
  assert.throws(
    () => serializeQueueCheckpoint(queue, { schema_version: 99 }, { now: NOW }),
    /state/i,
  );
});

test("migrates legacy state and validates the complete checkpoint before restore", () => {
  const prepared = prepareQueueCheckpoint([comment(saved())], { now: NOW });
  assert.deepEqual(prepared.queue, queue);
  assert.equal(prepared.state.resources.policy, "free-tier-only");
  assert.equal(prepared.state.resources.providers.gemini, undefined);
  assert.equal(prepared.state.quota.policy, "free-tier-only");
});

const legacyCompletedTask = () => ({
  id: "legacy-release-task",
  title: "Legacy release task",
  description: "A completed task from a checkpoint predating strict release evidence.",
  status: "completed",
  priority: 60,
  dependencies: [],
  attempt_count: 1,
  created_at: "2026-12-02T00:00:00.000Z",
  retry_after: null,
  checkpoint: "Pull request merged into main.",
  acceptance_criteria: ["Exact-SHA release evidence is verified."],
  issue_url: "https://github.com/acme/repo/issues/305",
  pr_url: "https://github.com/acme/repo/pull/306",
  commit_sha: "merge-sha-306",
  evidence: "Merged PR #306.",
  completed_at: "2026-12-03T00:00:00.000Z",
});

const verifiedReleaseEvidence = () => ({
  schema_version: 1,
  pr_head_sha: "pr-head-sha",
  merge_commit_sha: "merge-sha-306",
  pr_workflows: {
    CI: { run_id: 11, run_number: 508, head_sha: "pr-head-sha" },
    "Browser E2E": { run_id: 12, run_number: 36, head_sha: "pr-head-sha" },
  },
  main_ci_run_id: 13,
  deployment_run_id: 14,
  deployment_conclusion: "success",
  deployment_health_steps: {
    worker_health: { number: 8, conclusion: "success" },
    homepage_smoke: { number: 9, conclusion: "success" },
  },
});

test("checkpoint merge preserves verified completion over a newer stale queued copy", () => {
  const completed = {
    ...legacyCompletedTask(),
    updated_at: "2026-12-02T00:00:00.000Z",
    completion_version: 2,
    release_evidence: verifiedReleaseEvidence(),
  };
  const staleQueued = {
    ...completed,
    status: "queued",
    updated_at: "2026-12-04T00:00:00.000Z",
  };
  const dependent = {
    id: "dependent-release-task",
    title: "Dependent release task",
    description: "Must become eligible after its prerequisite is verified complete.",
    status: "queued",
    priority: 50,
    dependencies: ["legacy-release-task"],
    attempt_count: 0,
    created_at: "2026-12-02T00:00:00.000Z",
    retry_after: null,
    checkpoint: "Waiting for the prerequisite.",
    acceptance_criteria: ["The prerequisite is complete."],
  };
  const makeQueue = (prerequisite) => ({
    schema_version: 1,
    updated_at: "2026-12-04T00:00:00.000Z",
    tasks: [prerequisite, structuredClone(dependent)],
  });
  const checkpointState = structuredClone(legacyState);

  for (const [checkpointTask, seedTask] of [
    [completed, staleQueued],
    [staleQueued, completed],
  ]) {
    const merged = mergeQueueCheckpointWithSeed(
      { queue: makeQueue(checkpointTask), state: structuredClone(checkpointState) },
      makeQueue(seedTask),
      structuredClone(legacyState),
      { now: NOW },
    );
    const prerequisite = merged.queue.tasks.find((task) => task.id === "legacy-release-task");
    const child = merged.queue.tasks.find((task) => task.id === "dependent-release-task");
    assert.equal(prerequisite.status, "completed");
    assert.equal(child.status, "queued");
    assert.ok(child.dependencies.every((id) =>
      merged.queue.tasks.find((task) => task.id === id)?.status === "completed"
    ));
  }
});

test("downgrades legacy completed issue-backed tasks without verified release evidence", () => {
  const task = legacyCompletedTask();
  const savedQueue = { schema_version: 1, tasks: [task] };

  assert.equal(normalizeLegacyCompletedTasks(savedQueue, { now: NOW }), 1);
  assert.equal(task.status, "awaiting_validation");
  assert.equal(task.completed_at, undefined);
  assert.equal(task.completion_version, undefined);
  assert.equal(task.release_evidence, undefined);
  assert.equal(task.evidence, undefined);
  assert.deepEqual(task.release_evidence_pending, [
    "Legacy completed checkpoint has no complete verified release evidence; exact-SHA reconciliation is required.",
  ]);
  assert.equal(task.commit_sha, "merge-sha-306");
  assert.match(task.checkpoint, /downgraded to awaiting_validation/);
  assert.equal(task.updated_at, new Date(NOW).toISOString());
  assert.doesNotThrow(() => validateTaskQueue(savedQueue));
});

test("downgrades completed tasks with release evidence but missing completion version", () => {
  const task = {
    ...legacyCompletedTask(),
    release_evidence: verifiedReleaseEvidence(),
  };
  const savedQueue = { schema_version: 1, tasks: [task] };

  assert.equal(normalizeLegacyCompletedTasks(savedQueue, { now: NOW }), 1);
  assert.equal(task.status, "awaiting_validation");
  assert.equal(task.completion_version, undefined);
  assert.equal(task.release_evidence, undefined);
  assert.doesNotThrow(() => validateTaskQueue(savedQueue));
});

test("preserves legacy completed tasks that already contain complete verified release evidence", () => {
  const task = {
    ...legacyCompletedTask(),
    completion_version: 2,
    release_evidence: verifiedReleaseEvidence(),
  };
  const savedQueue = { schema_version: 1, tasks: [task] };

  assert.equal(normalizeLegacyCompletedTasks(savedQueue, { now: NOW }), 0);
  assert.equal(task.status, "completed");
  assert.equal(task.completed_at, "2026-12-03T00:00:00.000Z");
  assert.doesNotThrow(() => validateTaskQueue(savedQueue));
});

test("normalizes legacy completed tasks before validating and restoring the checkpoint", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "queue-restore-legacy-completion-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const legacyQueue = { schema_version: 1, tasks: [legacyCompletedTask()] };

  const result = await restoreQueueCheckpoint(
    [comment(saved(legacyState, legacyQueue))],
    { root, now: NOW },
  );

  assert.equal(result.queueTasks, 1);
  const restoredQueue = JSON.parse(await fs.readFile(path.join(root, ".github/agents/tasks.json"), "utf8"));
  assert.equal(restoredQueue.tasks[0].status, "awaiting_validation");
  assert.doesNotThrow(() => validateTaskQueue(restoredQueue));
});

test("rejects malformed latest trusted checkpoint instead of falling back to an older one", () => {
  const valid = comment(saved(), { id: 1 });
  const malformed = { id: 2, user: { login: "github-actions[bot]", type: "Bot" }, body: "<!-- agent-queue-state-v1:not*base64 -->" };
  assert.throws(() => prepareQueueCheckpoint([valid, malformed], { now: NOW }), /exactly one valid payload marker/);
});

test("rejects invalid queue payloads before writing either state file", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "queue-restore-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const invalidQueue = { ...queue, tasks: [{ id: "!" }] };
  await assert.rejects(
    restoreQueueCheckpoint([comment(saved(legacyState, invalidQueue))], { root, now: NOW }),
    /Invalid task id/,
  );
  await assert.rejects(fs.access(path.join(root, ".github/agents/tasks.json")), { code: "ENOENT" });
  await assert.rejects(fs.access(path.join(root, ".github/agents/state.json")), { code: "ENOENT" });
});

test("rejects paid legacy policy and invalid state before writing", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "queue-restore-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const paidState = { ...legacyState, quota: { ...legacyState.quota, policy: "paid" } };
  await assert.rejects(
    restoreQueueCheckpoint([comment(saved(paidState))], { root, now: NOW }),
    /free-tier-only/,
  );
  await assert.rejects(fs.access(path.join(root, ".github/agents/tasks.json")), { code: "ENOENT" });
});

test("restores only after validation and persists migrated resources", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "queue-restore-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const result = await restoreQueueCheckpoint([comment(saved())], { root, now: NOW });
  assert.equal(result.queueTasks, 0);
  assert.equal(result.migrated, true);
  const restoredState = JSON.parse(await fs.readFile(path.join(root, ".github/agents/state.json"), "utf8"));
  const restoredQueue = JSON.parse(await fs.readFile(path.join(root, ".github/agents/tasks.json"), "utf8"));
  assert.equal(restoredState.resources.policy, "free-tier-only");
  assert.deepEqual(restoredQueue, queue);
});


test("rolls back the queue file when committing the state file fails", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "queue-restore-rollback-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const queuePath = path.join(root, "tasks.json");
  const statePath = path.join(root, "state.json");
  const oldQueue = { schema_version: 1, tasks: [{ id: "old-task" }] };
  const oldState = { schema_version: 1, marker: "old-state" };
  await fs.writeFile(queuePath, JSON.stringify(oldQueue));
  await fs.writeFile(statePath, JSON.stringify(oldState));
  const realRename = fs.rename.bind(fs);
  let failStateCommitOnce = true;
  const injectedRename = async (source, destination) => {
    if (destination === statePath && failStateCommitOnce) {
      failStateCommitOnce = false;
      throw new Error("injected state rename failure");
    }
    return realRename(source, destination);
  };
  await assert.rejects(
    writeQueueStatePair(queuePath, queue, statePath, { schema_version: 1, marker: "new-state" }, { rename: injectedRename }),
    /injected state rename failure/,
  );
  assert.deepEqual(JSON.parse(await fs.readFile(queuePath, "utf8")), oldQueue);
  assert.deepEqual(JSON.parse(await fs.readFile(statePath, "utf8")), oldState);
});


test("recovers both original files from a journal left by an interrupted restore", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "queue-restore-crash-recovery-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const queuePath = path.join(root, "tasks.json");
  const statePath = path.join(root, "state.json");
  const journalPath = path.join(root, ".queue-state-restore-journal.json");
  const oldQueue = { schema_version: 1, marker: "old-queue" };
  const oldState = { schema_version: 1, marker: "old-state" };
  await fs.writeFile(queuePath, JSON.stringify({ schema_version: 1, marker: "partially-restored-queue" }));
  await fs.writeFile(statePath, JSON.stringify(oldState));
  await fs.writeFile(journalPath, JSON.stringify({
    schema_version: 1,
    queue_file: "tasks.json",
    state_file: "state.json",
    original_queue: Buffer.from(JSON.stringify(oldQueue)).toString("base64"),
    original_state: Buffer.from(JSON.stringify(oldState)).toString("base64"),
  }));

  assert.equal(await recoverQueueStatePair(queuePath, statePath), true);
  assert.deepEqual(JSON.parse(await fs.readFile(queuePath, "utf8")), oldQueue);
  assert.deepEqual(JSON.parse(await fs.readFile(statePath, "utf8")), oldState);
  await assert.rejects(fs.access(journalPath), { code: "ENOENT" });
});

test("preserves a fully committed queue/state pair when cleanup was interrupted", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "queue-restore-committed-journal-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const queuePath = path.join(root, "tasks.json");
  const statePath = path.join(root, "state.json");
  const journalPath = path.join(root, ".queue-state-restore-journal.json");
  const oldQueue = { schema_version: 1, marker: "old-queue" };
  const oldState = { schema_version: 1, marker: "old-state" };
  const committedQueue = { schema_version: 1, marker: "committed-queue" };
  const committedState = { schema_version: 1, marker: "committed-state" };
  await fs.writeFile(queuePath, JSON.stringify(committedQueue));
  await fs.writeFile(statePath, JSON.stringify(committedState));
  await fs.writeFile(journalPath, JSON.stringify({
    schema_version: 2,
    phase: "committed",
    queue_file: "tasks.json",
    state_file: "state.json",
    original_queue: Buffer.from(JSON.stringify(oldQueue)).toString("base64"),
    original_state: Buffer.from(JSON.stringify(oldState)).toString("base64"),
  }));

  assert.equal(await recoverQueueStatePair(queuePath, statePath), true);
  assert.deepEqual(JSON.parse(await fs.readFile(queuePath, "utf8")), committedQueue);
  assert.deepEqual(JSON.parse(await fs.readFile(statePath, "utf8")), committedState);
  await assert.rejects(fs.access(journalPath), { code: "ENOENT" });
});

test("refuses a recovery journal that names unexpected files", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "queue-restore-invalid-journal-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const queuePath = path.join(root, "tasks.json");
  const statePath = path.join(root, "state.json");
  const journalPath = path.join(root, ".queue-state-restore-journal.json");
  await fs.writeFile(journalPath, JSON.stringify({
    schema_version: 1,
    queue_file: "other.json",
    state_file: "state.json",
    original_queue: null,
    original_state: null,
  }));
  await assert.rejects(recoverQueueStatePair(queuePath, statePath), /does not match the expected files/);
  await fs.access(journalPath);
});


test("keeps the journal when recovery is interrupted and safely retries recovery", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "queue-restore-recovery-retry-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const queuePath = path.join(root, "tasks.json");
  const statePath = path.join(root, "state.json");
  const journalPath = path.join(root, ".queue-state-restore-journal.json");
  const oldQueue = { schema_version: 1, marker: "original-queue" };
  const oldState = { schema_version: 1, marker: "original-state" };
  await fs.writeFile(queuePath, JSON.stringify({ schema_version: 1, marker: "partial-queue" }));
  await fs.writeFile(statePath, JSON.stringify({ schema_version: 1, marker: "partial-state" }));
  await fs.writeFile(journalPath, JSON.stringify({
    schema_version: 1,
    queue_file: "tasks.json",
    state_file: "state.json",
    original_queue: Buffer.from(JSON.stringify(oldQueue)).toString("base64"),
    original_state: Buffer.from(JSON.stringify(oldState)).toString("base64"),
  }));
  const realRename = fs.rename.bind(fs);
  let failStateRecoveryOnce = true;
  const injectedRename = async (source, destination) => {
    if (destination === statePath && failStateRecoveryOnce) {
      failStateRecoveryOnce = false;
      throw new Error("injected recovery interruption");
    }
    return realRename(source, destination);
  };
  await assert.rejects(recoverQueueStatePair(queuePath, statePath, { rename: injectedRename }), /injected recovery interruption/);
  await fs.access(journalPath);
  assert.deepEqual(JSON.parse(await fs.readFile(queuePath, "utf8")), oldQueue);
  assert.deepEqual(JSON.parse(await fs.readFile(statePath, "utf8")), { schema_version: 1, marker: "partial-state" });
  assert.equal(await recoverQueueStatePair(queuePath, statePath), true);
  assert.deepEqual(JSON.parse(await fs.readFile(queuePath, "utf8")), oldQueue);
  assert.deepEqual(JSON.parse(await fs.readFile(statePath, "utf8")), oldState);
  await assert.rejects(fs.access(journalPath), { code: "ENOENT" });
});

test("startup recovery runs before checkpoint selection, even when no new checkpoint exists", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "queue-restore-startup-recovery-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const agents = path.join(root, ".github", "agents");
  await fs.mkdir(agents, { recursive: true });
  const queuePath = path.join(agents, "tasks.json");
  const statePath = path.join(agents, "state.json");
  const journalPath = path.join(agents, ".queue-state-restore-journal.json");
  const oldQueue = { schema_version: 1, marker: "before-interruption" };
  const oldState = { schema_version: 1, marker: "before-interruption" };
  await fs.writeFile(queuePath, JSON.stringify({ schema_version: 1, marker: "partial" }));
  await fs.writeFile(statePath, JSON.stringify(oldState));
  await fs.writeFile(journalPath, JSON.stringify({
    schema_version: 1,
    queue_file: "tasks.json",
    state_file: "state.json",
    original_queue: Buffer.from(JSON.stringify(oldQueue)).toString("base64"),
    original_state: Buffer.from(JSON.stringify(oldState)).toString("base64"),
  }));
  assert.equal(await restoreQueueCheckpoint([], { root, now: NOW }), null);
  assert.deepEqual(JSON.parse(await fs.readFile(queuePath, "utf8")), oldQueue);
  assert.deepEqual(JSON.parse(await fs.readFile(statePath, "utf8")), oldState);
  await assert.rejects(fs.access(journalPath), { code: "ENOENT" });
});

test("refuses corrupt journal bytes without deleting the recovery journal", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "queue-restore-corrupt-journal-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const queuePath = path.join(root, "tasks.json");
  const statePath = path.join(root, "state.json");
  const journalPath = path.join(root, ".queue-state-restore-journal.json");
  await fs.writeFile(journalPath, JSON.stringify({
    schema_version: 1,
    queue_file: "tasks.json",
    state_file: "state.json",
    original_queue: "not-valid-base64!",
    original_state: null,
  }));
  await assert.rejects(recoverQueueStatePair(queuePath, statePath), /invalid queue bytes/);
  await fs.access(journalPath);
});

test("preserves committed recovery evidence when either current file is invalid", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "queue-restore-invalid-committed-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const queuePath = path.join(root, "tasks.json");
  const statePath = path.join(root, "state.json");
  const journalPath = path.join(root, ".queue-state-restore-journal.json");
  await fs.writeFile(queuePath, "{invalid");
  await fs.writeFile(statePath, JSON.stringify({ schema_version: 1 }));
  await fs.writeFile(journalPath, JSON.stringify({
    schema_version: 2,
    phase: "committed",
    queue_file: "tasks.json",
    state_file: "state.json",
    original_queue: Buffer.from(JSON.stringify({ schema_version: 1 })).toString("base64"),
    original_state: Buffer.from(JSON.stringify({ schema_version: 1 })).toString("base64"),
  }));
  await assert.rejects(
    recoverQueueStatePair(queuePath, statePath),
    /invalid current file pair/,
  );
  await fs.access(journalPath);
});


test("verifies committed queue/state journal hashes before discarding recovery evidence", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "queue-restore-committed-hashes-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const queuePath = path.join(root, "tasks.json");
  const statePath = path.join(root, "state.json");
  const journalPath = path.join(root, ".queue-state-restore-journal.json");
  const oldQueue = { schema_version: 1, marker: "old-queue" };
  const oldState = { schema_version: 1, marker: "old-state" };
  const committedQueue = { schema_version: 1, marker: "committed-queue" };
  const committedState = { schema_version: 1, marker: "committed-state" };
  const queueBytes = Buffer.from(JSON.stringify(committedQueue, null, 2) + "\n", "utf8");
  const stateBytes = Buffer.from(JSON.stringify(committedState, null, 2) + "\n", "utf8");
  const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

  await fs.writeFile(queuePath, queueBytes);
  await fs.writeFile(statePath, stateBytes);
  await fs.writeFile(journalPath, JSON.stringify({
    schema_version: 3,
    phase: "committed",
    queue_file: "tasks.json",
    state_file: "state.json",
    original_queue: Buffer.from(JSON.stringify(oldQueue)).toString("base64"),
    original_state: Buffer.from(JSON.stringify(oldState)).toString("base64"),
    queue_sha256: digest(queueBytes),
    state_sha256: digest(stateBytes),
  }));

  assert.equal(await recoverQueueStatePair(queuePath, statePath), true);
  assert.deepEqual(JSON.parse(await fs.readFile(queuePath, "utf8")), committedQueue);
  assert.deepEqual(JSON.parse(await fs.readFile(statePath, "utf8")), committedState);
  await assert.rejects(fs.access(journalPath), { code: "ENOENT" });

  const mismatchedQueueBytes = Buffer.from(JSON.stringify({ schema_version: 1, marker: "different-valid-json" }, null, 2) + "\n", "utf8");
  await fs.writeFile(queuePath, mismatchedQueueBytes);
  await fs.writeFile(journalPath, JSON.stringify({
    schema_version: 3,
    phase: "committed",
    queue_file: "tasks.json",
    state_file: "state.json",
    original_queue: Buffer.from(JSON.stringify(oldQueue)).toString("base64"),
    original_state: Buffer.from(JSON.stringify(oldState)).toString("base64"),
    queue_sha256: digest(queueBytes),
    state_sha256: digest(stateBytes),
  }));

  await assert.rejects(
    recoverQueueStatePair(queuePath, statePath),
    /hashes do not match the current file pair/,
  );
  await fs.access(journalPath);
});

test("selects and restores a compressed SHA-256 verified v2 checkpoint", () => {
  const legacy = comment(saved(), { id: 1 });
  const compressed = compressedComment(saved(), { id: 2 });
  assert.equal(selectLatestTrustedCheckpoint([legacy, compressed]).id, 2);
  const prepared = prepareQueueCheckpoint([compressed], { now: NOW });
  assert.deepEqual(prepared.queue, queue);
  assert.equal(prepared.commentId, 2);
});

test("rejects compressed checkpoint payloads whose SHA-256 digest does not match", () => {
  const compressed = compressedComment(saved(), { id: 3 });
  const tampered = {
    ...compressed,
    body: compressed.body.replace(/agent-queue-state-v2:([a-f0-9])/, (_, first) =>
      "agent-queue-state-v2:" + (first === "0" ? "1" : "0")),
  };
  assert.throws(
    () => prepareQueueCheckpoint([tampered], { now: NOW }),
    /SHA-256 verification failed/,
  );
});

test("rejects compressed checkpoint payloads that exceed the compressed byte limit", () => {
  const oversized = {
    id: 4,
    user: { login: "github-actions[bot]", type: "Bot" },
    body: "<!-- agent-queue-state-v2:" + "a".repeat(64) + ":" + Buffer.alloc(1024 * 1024 + 1).toString("base64") + " -->",
  };
  assert.throws(
    () => prepareQueueCheckpoint([oversized], { now: NOW }),
    /invalid or oversized base64/,
  );
});

test("rejects compressed checkpoints whose decompressed JSON exceeds the restore limit", () => {
  const compressed = gzipSync(Buffer.alloc(6 * 1024 * 1024 + 1, "a"), { level: 9 });
  const digest = createHash("sha256").update(compressed).digest("hex");
  const oversized = {
    id: 5,
    user: { login: "github-actions[bot]", type: "Bot" },
    body: "<!-- agent-queue-state-v2:" + digest + ":" + compressed.toString("base64") + " -->",
  };
  assert.throws(
    () => prepareQueueCheckpoint([oversized], { now: NOW }),
    /corrupt or exceeds the decompressed size limit/,
  );
});


test("clears malformed retry metadata only when the task is not waiting for a retry", () => {
  const queuedTask = {
    id: "queued-invalid-retry",
    title: "Queued task",
    description: "A queued task has no active retry delay.",
    status: "queued",
    priority: 10,
    dependencies: [],
    attempt_count: 0,
    created_at: "2026-12-02T00:00:00.000Z",
    retry_after: "not-a-date",
    checkpoint: "Ready for dispatch.",
    acceptance_criteria: ["The task can be safely claimed."]
  };
  const queuedQueue = { schema_version: 1, tasks: [queuedTask] };
  assert.equal(normalizeQueueDefaults(queuedQueue, { now: NOW }), 1);
  assert.equal(queuedTask.retry_after, null);
  assert.doesNotThrow(() => validateTaskQueue(queuedQueue));

  const retryWaitTask = {
    ...queuedTask,
    id: "retry-wait-invalid",
    status: "retry_wait",
    retry_after: "not-a-date",
  };
  const retryWaitQueue = { schema_version: 1, tasks: [retryWaitTask] };
  assert.throws(
    () => normalizeQueueDefaults(retryWaitQueue, { now: NOW }),
    /refusing to discard an active retry delay/,
  );
  assert.equal(retryWaitTask.retry_after, "not-a-date");
});
