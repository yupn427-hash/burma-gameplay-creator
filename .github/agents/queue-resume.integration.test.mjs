import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { restoreQueueCheckpoint } from "./restore-queue-checkpoint.mjs";
import { formatQueueTaskPrompt, resolveQueueTaskContext } from "./queue-task-context.mjs";

const TASK_ID = "phase3-isolated-resume-task";
const OLD_TIMESTAMP = "2026-12-01T00:00:00.000Z";
const taskQueueScript = fileURLToPath(new URL("./task-queue.mjs", import.meta.url));

function checkpointComment(queue) {
  const state = {
    schema_version: 1,
    quota: {
      policy: "free-tier-only",
      daily_exhaustion: "persist-checkpoint-and-resume-on-next-scheduled-run",
      monthly_exhaustion: "wait-for-provider-reset-without-paid-fallback",
      last_error: null,
      retry_after: null,
    },
  };
  const payload = Buffer.from(JSON.stringify({
    schema_version: 1,
    queue,
    state,
  })).toString("base64");

  return {
    id: 9001,
    user: { login: "github-actions[bot]", type: "Bot" },
    body: "<!-- agent-queue-state-v1:" + payload + " -->",
  };
}

async function readQueue(root) {
  const file = path.join(root, ".github", "agents", "tasks.json");
  return JSON.parse(await fs.readFile(file, "utf8"));
}

function runQueueCommand(root, ...args) {
  return execFileSync(process.execPath, [taskQueueScript, ...args], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

test("restores an interrupted task and resumes the same task from its durable checkpoint", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "phase3-resume-e2e-"));
  t.after(async () => fs.rm(root, { recursive: true, force: true }));

  const originalTask = {
    id: TASK_ID,
    title: "Isolated Phase 3 resume verification",
    description: "Verify durable checkpoint restore and retry without external services.",
    status: "in_progress",
    priority: 70,
    dependencies: [],
    attempt_count: 1,
    created_at: OLD_TIMESTAMP,
    started_at: OLD_TIMESTAMP,
    updated_at: OLD_TIMESTAMP,
    retry_after: null,
    checkpoint: "Developer completed the first isolated step; Tester verification remains.",
    acceptance_criteria: [
      "The same task ID is retained after recovery.",
      "The prior checkpoint is retained after recovery.",
      "The task resumes without creating another queue task.",
    ],
    estimated_files: 1,
    risk: "routine",
  };
  const savedQueue = {
    schema_version: 1,
    updated_at: OLD_TIMESTAMP,
    tasks: [originalTask],
  };

  const restored = await restoreQueueCheckpoint(
    [checkpointComment(savedQueue)],
    { root, now: Date.parse("2026-12-05T00:00:00.000Z") },
  );
  assert.deepEqual(restored, {
    commentId: 9001,
    queueTasks: 1,
    addedSeedTasks: 0,
    migrated: true,
  });

  const restoredQueue = await readQueue(root);
  assert.equal(restoredQueue.tasks.length, 1);
  assert.equal(restoredQueue.tasks[0].id, TASK_ID);
  assert.equal(restoredQueue.tasks[0].checkpoint, originalTask.checkpoint);

  runQueueCommand(root, "recover-stale");
  const recoveredQueue = await readQueue(root);
  const recoveredTask = recoveredQueue.tasks[0];
  assert.equal(recoveredTask.status, "retry_wait");
  assert.equal(recoveredTask.attempt_count, 1);
  assert.match(recoveredTask.checkpoint, /Developer completed the first isolated step/);
  assert.match(recoveredTask.checkpoint, /Recovery: interrupted work detected/);

  // Simulate the bounded backoff period expiring; do not wait in real time.
  recoveredTask.retry_after = null;
  await fs.writeFile(
    path.join(root, ".github", "agents", "tasks.json"),
    JSON.stringify(recoveredQueue, null, 2) + "\n",
    { mode: 0o600 },
  );

  const claimOutput = runQueueCommand(root, "claim");
  assert.match(claimOutput, /"claimed":true/);

  const resumedQueue = await readQueue(root);
  assert.equal(resumedQueue.tasks.length, 1);
  const resumedTask = resumedQueue.tasks[0];
  assert.equal(resumedTask.id, TASK_ID);
  assert.equal(resumedTask.status, "in_progress");
  assert.equal(resumedTask.attempt_count, 2);
  assert.match(resumedTask.checkpoint, /Developer completed the first isolated step/);
  assert.match(resumedTask.checkpoint, /Recovery: interrupted work detected/);

  const context = resolveQueueTaskContext(JSON.stringify(resumedQueue), TASK_ID);
  assert.equal(context.id, TASK_ID);
  assert.deepEqual(context.acceptance_criteria, originalTask.acceptance_criteria);
  const prompt = formatQueueTaskPrompt(context);
  assert.match(prompt, /Queue task ID: phase3-isolated-resume-task/);
  assert.match(prompt, /Developer completed the first isolated step/);
  assert.match(prompt, /The same task ID is retained after recovery/);

  assert.equal(resumedQueue.tasks.filter((task) => task.id === TASK_ID).length, 1);
});
