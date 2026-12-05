import test from "node:test";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  prepareQueueCheckpoint,
  recoverQueueStatePair,
  restoreQueueCheckpoint,
  selectLatestTrustedCheckpoint,
  writeQueueStatePair,
} from "./restore-queue-checkpoint.mjs";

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

test("migrates legacy state and validates the complete checkpoint before restore", () => {
  const prepared = prepareQueueCheckpoint([comment(saved())], { now: NOW });
  assert.deepEqual(prepared.queue, queue);
  assert.equal(prepared.state.resources.policy, "free-tier-only");
  assert.equal(prepared.state.resources.providers.gemini, undefined);
  assert.equal(prepared.state.quota.policy, "free-tier-only");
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
