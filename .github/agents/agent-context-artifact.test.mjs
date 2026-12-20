import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { packContext, validateDispatcherRun, verifyContext } from "./agent-context-artifact.mjs";

function task(id, status = "in_progress") {
  return {
    id,
    title: "Artifact transfer test",
    description: "Verify durable context transfer.",
    status,
    priority: 10,
    dependencies: [],
    attempt_count: 1,
    created_at: "2026-12-01T00:00:00.000Z",
    retry_after: null,
    checkpoint: "Claimed for transfer test.",
    acceptance_criteria: ["Context is transferred safely."],
  };
}

async function fixture(t, options = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "agent-context-artifact-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const queuePath = path.join(root, "tasks.json");
  const maintenancePath = path.join(root, "maintenance.json");
  const outputDir = path.join(root, "artifact");
  await fs.writeFile(queuePath, JSON.stringify({ schema_version: 1, tasks: [task("transfer-task", options.status || "in_progress")] }));
  if (options.maintenanceMissing !== true) {
    await fs.writeFile(maintenancePath, JSON.stringify({ schema_version: 1, workflows: [] }));
  }
  return { root, queuePath, maintenancePath, outputDir };
}

test("packs and verifies a claimed queue task with integrity metadata", async (t) => {
  const paths = await fixture(t);
  const packed = await packContext({ ...paths, runId: "47612974785", taskId: "transfer-task" });
  assert.equal(packed.task_id, "transfer-task");
  const verified = await verifyContext({ inputDir: paths.outputDir, runId: "47612974785", taskId: "transfer-task" });
  assert.equal(verified.dispatcher_run_id, 47612974785);
});

test("continues with a warning when maintenance evidence is missing", async (t) => {
  const paths = await fixture(t, { maintenanceMissing: true });
  const packed = await packContext({ ...paths, runId: "47612974786", taskId: "transfer-task" });
  assert.match(packed.maintenance_warning, /file is missing/);
  const fallback = JSON.parse(await fs.readFile(path.join(paths.outputDir, "maintenance-evidence.json"), "utf8"));
  assert.equal(fallback.schema_version, 1);
  assert.equal(fallback.unavailable, true);
  assert.equal(fallback.workflow_history.available, false);
  assert.equal(fallback.dependency_scan.status, "unavailable");
  assert.match(fallback.warning, /continuing without maintenance signals/);
  const verified = await verifyContext({ inputDir: paths.outputDir, runId: "47612974786", taskId: "transfer-task" });
  assert.equal(verified.task_id, "transfer-task");
});

test("rejects an artifact from another dispatcher run or task", async (t) => {
  const paths = await fixture(t);
  await packContext({ ...paths, runId: "100", taskId: "transfer-task" });
  await assert.rejects(
    verifyContext({ inputDir: paths.outputDir, runId: "101", taskId: "transfer-task" }),
    /does not match/,
  );
  await assert.rejects(
    verifyContext({ inputDir: paths.outputDir, runId: "100", taskId: "different-task" }),
    /does not match/,
  );
});

test("rejects modified payload bytes even when the JSON remains valid", async (t) => {
  const paths = await fixture(t);
  await packContext({ ...paths, runId: "200", taskId: "transfer-task" });
  await fs.writeFile(path.join(paths.outputDir, "queue.json"), JSON.stringify({
    schema_version: 1,
    tasks: [task("transfer-task")],
  }));
  await assert.rejects(
    verifyContext({ inputDir: paths.outputDir, runId: "200", taskId: "transfer-task" }),
    /integrity check failed/,
  );
});

test("rejects queue snapshots whose claimed task is not in progress", async (t) => {
  const paths = await fixture(t, { status: "queued" });
  await assert.rejects(
    packContext({ ...paths, runId: "300", taskId: "transfer-task" }),
    /must be in_progress/,
  );
});

test("rejects missing tasks and invalid maintenance evidence", async (t) => {
  const paths = await fixture(t);
  await assert.rejects(
    packContext({ ...paths, runId: "400", taskId: "unknown-task" }),
    /does not contain task/,
  );
  await fs.writeFile(paths.maintenancePath, JSON.stringify({ schema_version: 2 }));
  await assert.rejects(
    packContext({ ...paths, runId: "400", taskId: "transfer-task" }),
    /Maintenance evidence schema is invalid/,
  );
});

test("rejects oversized queue and maintenance payloads before publishing an artifact", async (t) => {
  const paths = await fixture(t);
  await fs.writeFile(paths.queuePath, "x".repeat(5 * 1024 * 1024 + 1));
  await assert.rejects(
    packContext({ ...paths, runId: "500", taskId: "transfer-task" }),
    /Queue snapshot must be between/,
  );
  await fs.writeFile(paths.queuePath, JSON.stringify({ schema_version: 1, tasks: [task("transfer-task")] }));
  await fs.writeFile(paths.maintenancePath, "x".repeat(1024 * 1024 + 1));
  await assert.rejects(
    packContext({ ...paths, runId: "500", taskId: "transfer-task" }),
    /Maintenance evidence must be between/,
  );
});

test("rejects corrupted manifest metadata", async (t) => {
  const paths = await fixture(t);
  await packContext({ ...paths, runId: "600", taskId: "transfer-task" });
  await fs.writeFile(path.join(paths.outputDir, "manifest.json"), JSON.stringify({ schema_version: 1 }));
  await assert.rejects(
    verifyContext({ inputDir: paths.outputDir, runId: "600", taskId: "transfer-task" }),
    /does not match/,
  );
});



test("supports queue and maintenance payloads larger than the former workflow input limits", async (t) => {
  const paths = await fixture(t);
  const queue = {
    schema_version: 1,
    tasks: [{ ...task("transfer-task"), retained_context: "q".repeat(55 * 1024) }],
  };
  const maintenance = {
    schema_version: 1,
    workflows: [],
    retained_diagnostics: "m".repeat(25 * 1024),
  };
  await fs.writeFile(paths.queuePath, JSON.stringify(queue));
  await fs.writeFile(paths.maintenancePath, JSON.stringify(maintenance));
  const packed = await packContext({ ...paths, runId: "800", taskId: "transfer-task" });
  assert.ok(packed.queue_bytes > 50 * 1024);
  assert.ok(packed.maintenance_bytes > 20 * 1024);
  const verified = await verifyContext({ inputDir: paths.outputDir, runId: "800", taskId: "transfer-task" });
  assert.equal(verified.task_id, "transfer-task");
});

const trustedQueueRun = (overrides = {}) => ({
  id: 47612974785,
  name: "AI Agent Team",
  path: ".github/workflows/ai-agent-team.yml",
  event: "schedule",
  actor: { login: "yupn427-hash" },
  head_branch: "main",
  status: "in_progress",
  head_sha: "a".repeat(40),
  repository: { full_name: "yupn427-hash/burma-gameplay-creator" },
  ...overrides,
});

test("accepts only the active owner-authorized AI Agent Team queue workflow as an artifact source", () => {
  for (const event of ["schedule", "workflow_dispatch"]) {
    const result = validateDispatcherRun(trustedQueueRun({ event }), 47612974785, "yupn427-hash/burma-gameplay-creator");
    assert.equal(result.workflow, "AI Agent Team");
    assert.equal(result.branch, "main");
  }
});

test("rejects legacy dispatcher workflows and untrusted AI Agent Team runs", () => {
  const invalidRuns = [
    trustedQueueRun({ name: "Autonomous Agent Queue Dispatcher", path: ".github/workflows/autonomous-agent-queue.yml" }),
    trustedQueueRun({ name: "Self-Driving Roadmap Orchestrator", path: ".github/workflows/self-driving-roadmap-orchestrator.yml" }),
    trustedQueueRun({ actor: { login: "another-user" } }),
    trustedQueueRun({ path: ".github/workflows/other.yml" }),
    trustedQueueRun({ event: "issues" }),
    trustedQueueRun({ head_branch: "feature/agent-run" }),
    trustedQueueRun({ status: "failure" }),
    trustedQueueRun({ head_sha: "not-a-commit" }),
    trustedQueueRun({ repository: { full_name: "another/repo" } }),
  ];
  for (const run of invalidRuns) {
    assert.throws(
      () => validateDispatcherRun(run, 47612974785, "yupn427-hash/burma-gameplay-creator"),
      /owner-authorized main-branch AI Agent Team queue run/,
    );
  }
});
