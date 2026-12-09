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
  await fs.writeFile(maintenancePath, JSON.stringify({ schema_version: 1, workflows: [] }));
  return { root, queuePath, maintenancePath, outputDir };
}

test("packs and verifies a claimed queue task with integrity metadata", async (t) => {
  const paths = await fixture(t);
  const packed = await packContext({ ...paths, runId: "47612974785", taskId: "transfer-task" });
  assert.equal(packed.task_id, "transfer-task");
  const verified = await verifyContext({ inputDir: paths.outputDir, runId: "47612974785", taskId: "transfer-task" });
  assert.equal(verified.dispatcher_run_id, 47612974785);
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

test("accepts only an active or completed main-branch queue dispatcher run from this repository", () => {
  const run = {
    id: 700,
    name: "Autonomous Agent Queue Dispatcher",
    path: ".github/workflows/autonomous-agent-queue.yml",
    head_branch: "main",
    event: "workflow_dispatch",
    status: "in_progress",
    head_sha: "a".repeat(40),
    repository: { full_name: "acme/repo" },
  };
  assert.equal(validateDispatcherRun(run, "700", "acme/repo").run_id, 700);
  assert.throws(() => validateDispatcherRun({ ...run, head_branch: "feature" }, "700", "acme/repo"), /trusted main-branch/);
  assert.throws(() => validateDispatcherRun({ ...run, name: "Other Workflow" }, "700", "acme/repo"), /trusted main-branch/);
  assert.throws(() => validateDispatcherRun({ ...run, event: "pull_request" }, "700", "acme/repo"), /trusted main-branch/);
  assert.throws(() => validateDispatcherRun({ ...run, repository: { full_name: "other/repo" } }, "700", "acme/repo"), /trusted main-branch/);
  assert.throws(() => validateDispatcherRun(run, "701", "acme/repo"), /run ID does not match/);
});

test("accepts owner-initiated main-branch Self-Driving Orchestrator runs as queue context sources", () => {
  const run = {
    id: 900,
    name: "Self-Driving Roadmap Orchestrator",
    path: ".github/workflows/self-driving-roadmap-orchestrator.yml",
    head_branch: "main",
    event: "push",
    status: "in_progress",
    head_sha: "b".repeat(40),
    actor: { login: "acme" },
    repository: { full_name: "acme/repo" },
  };
  assert.equal(validateDispatcherRun(run, "900", "acme/repo").run_id, 900);
  assert.throws(
    () => validateDispatcherRun({ ...run, actor: { login: "another-user" } }, "900", "acme/repo"),
    /trusted main-branch/,
  );
  assert.throws(
    () => validateDispatcherRun({ ...run, event: "pull_request" }, "900", "acme/repo"),
    /trusted main-branch/,
  );
  assert.throws(
    () => validateDispatcherRun({ ...run, head_branch: "feature" }, "900", "acme/repo"),
    /trusted main-branch/,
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
