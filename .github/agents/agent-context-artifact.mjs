import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { validateTaskQueue } from "./task-queue.mjs";

const MAX_QUEUE_BYTES = 5 * 1024 * 1024;
const MAX_MAINTENANCE_BYTES = 1024 * 1024;
const FILES = {
  queue: "queue.json",
  maintenance: "maintenance-evidence.json",
  manifest: "manifest.json",
};

function parseArgs(argv) {
  const values = new Map();
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    const value = argv[index + 1];
    if (!key?.startsWith("--") || !value || values.has(key)) {
      throw new Error("Arguments must be unique --key value pairs.");
    }
    values.set(key, value);
  }
  return values;
}

function required(values, key) {
  const value = values.get("--" + key);
  if (!value || !value.trim()) throw new Error("Missing required --" + key + " argument.");
  return value;
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function readBounded(filePath, maximumBytes, label) {
  const stat = await fs.lstat(filePath);
  if (!stat.isFile()) throw new Error(label + " must be a regular file.");
  if (stat.size === 0 || stat.size > maximumBytes) {
    throw new Error(label + " must be between 1 and " + maximumBytes + " bytes.");
  }
  const bytes = await fs.readFile(filePath);
  if (bytes.byteLength !== stat.size || bytes.byteLength > maximumBytes) {
    throw new Error(label + " changed while being read or exceeded its configured size limit.");
  }
  return bytes;
}

async function readMaintenanceEvidence(filePath) {
  try {
    return {
      bytes: await readBounded(filePath, MAX_MAINTENANCE_BYTES, "Maintenance evidence"),
      warning: null,
    };
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
    const warning = "Maintenance evidence file is missing; continuing without maintenance signals.";
    console.warn("AGENT_CONTEXT_MAINTENANCE_WARNING " + warning);
    return {
      bytes: Buffer.from(JSON.stringify({
        schema_version: 1,
        generated_at: new Date().toISOString(),
        unavailable: true,
        warning,
        workflow_history: {
          available: false,
          error: warning,
          attempt_history_available: false,
          attempt_history_truncated: false,
          history_truncated: false,
          recent_run_count: 0,
          latest_deployment: null,
          failed_deployment: null,
          flaky_tests: [],
        },
        dependency_scan: {
          status: "unavailable",
          scanned_packages: 0,
          advisory_count: 0,
          advisories: [],
          truncated: false,
          failed_details: 0,
          error: warning,
        },
      }) + "\n", "utf8"),
      warning,
    };
  }
}

function validateTask(queue, taskId) {
  validateTaskQueue(queue);
  const task = queue.tasks.find((entry) => entry.id === taskId);
  if (!task) throw new Error("Artifact queue snapshot does not contain task " + taskId + ".");
  if (task.status !== "in_progress") {
    throw new Error("Artifact queue task must be in_progress; found " + task.status + ".");
  }
}

export async function packContext({ queuePath, maintenancePath, outputDir, runId, taskId }) {
  if (!/^\d+$/.test(String(runId)) || !Number.isSafeInteger(Number(runId)) || Number(runId) < 1) {
    throw new Error("Dispatcher run ID must be a positive integer.");
  }
  if (typeof taskId !== "string" || !/^[a-z0-9][a-z0-9-]{2,63}$/.test(taskId)) {
    throw new Error("Task ID is invalid.");
  }

  const [queueBytes, maintenanceResult] = await Promise.all([
    readBounded(queuePath, MAX_QUEUE_BYTES, "Queue snapshot"),
    readMaintenanceEvidence(maintenancePath),
  ]);
  const maintenanceBytes = maintenanceResult.bytes;
  let queue;
  let maintenance;
  try {
    queue = JSON.parse(queueBytes.toString("utf8"));
    maintenance = JSON.parse(maintenanceBytes.toString("utf8"));
  } catch {
    throw new Error("Queue snapshot or maintenance evidence is not valid JSON.");
  }
  validateTask(queue, taskId);
  if (!maintenance || maintenance.schema_version !== 1 || typeof maintenance !== "object" || Array.isArray(maintenance)) {
    throw new Error("Maintenance evidence schema is invalid.");
  }

  const normalizedQueue = Buffer.from(JSON.stringify(queue) + "\n", "utf8");
  const normalizedMaintenance = Buffer.from(JSON.stringify(maintenance) + "\n", "utf8");
  if (normalizedQueue.byteLength > MAX_QUEUE_BYTES || normalizedMaintenance.byteLength > MAX_MAINTENANCE_BYTES) {
    throw new Error("Normalized context exceeds its configured size limit.");
  }

  await fs.mkdir(outputDir, { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(outputDir, FILES.queue), normalizedQueue, { mode: 0o600 }),
    fs.writeFile(path.join(outputDir, FILES.maintenance), normalizedMaintenance, { mode: 0o600 }),
  ]);
  const manifest = {
    schema_version: 1,
    dispatcher_run_id: Number(runId),
    task_id: taskId,
    created_at: new Date().toISOString(),
    files: {
      [FILES.queue]: { size_bytes: normalizedQueue.byteLength, sha256: sha256(normalizedQueue) },
      [FILES.maintenance]: { size_bytes: normalizedMaintenance.byteLength, sha256: sha256(normalizedMaintenance) },
    },
  };
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + "\n", "utf8");
  await fs.writeFile(path.join(outputDir, FILES.manifest), manifestBytes, { mode: 0o600 });
  return {
    dispatcher_run_id: Number(runId),
    task_id: taskId,
    queue_bytes: normalizedQueue.byteLength,
    maintenance_bytes: normalizedMaintenance.byteLength,
    maintenance_warning: maintenanceResult.warning,
  };
}

export async function verifyContext({ inputDir, runId, taskId }) {
  if (!/^\d+$/.test(String(runId)) || !Number.isSafeInteger(Number(runId)) || Number(runId) < 1) {
    throw new Error("Expected dispatcher run ID must be a positive integer.");
  }
  if (typeof taskId !== "string" || !/^[a-z0-9][a-z0-9-]{2,63}$/.test(taskId)) {
    throw new Error("Expected task ID is invalid.");
  }

  const manifestBytes = await readBounded(path.join(inputDir, FILES.manifest), 16 * 1024, "Artifact manifest");
  let manifest;
  try {
    manifest = JSON.parse(manifestBytes.toString("utf8"));
  } catch {
    throw new Error("Artifact manifest is not valid JSON.");
  }
  if (!manifest || manifest.schema_version !== 1 ||
      manifest.dispatcher_run_id !== Number(runId) || manifest.task_id !== taskId ||
      !manifest.files || typeof manifest.files !== "object") {
    throw new Error("Artifact manifest does not match the requested dispatcher run and task.");
  }

  const specs = [
    { name: FILES.queue, maximum: MAX_QUEUE_BYTES },
    { name: FILES.maintenance, maximum: MAX_MAINTENANCE_BYTES },
  ];
  const loaded = {};
  for (const spec of specs) {
    const expected = manifest.files[spec.name];
    if (!expected || !Number.isSafeInteger(expected.size_bytes) || expected.size_bytes < 1 ||
        expected.size_bytes > spec.maximum || !/^[a-f0-9]{64}$/.test(expected.sha256 || "")) {
      throw new Error("Artifact manifest contains invalid metadata for " + spec.name + ".");
    }
    const bytes = await readBounded(path.join(inputDir, spec.name), spec.maximum, spec.name);
    if (bytes.byteLength !== expected.size_bytes || sha256(bytes) !== expected.sha256) {
      throw new Error("Artifact integrity check failed for " + spec.name + ".");
    }
    loaded[spec.name] = bytes;
  }

  let queue;
  let maintenance;
  try {
    queue = JSON.parse(loaded[FILES.queue].toString("utf8"));
    maintenance = JSON.parse(loaded[FILES.maintenance].toString("utf8"));
  } catch {
    throw new Error("Verified context files contain invalid JSON.");
  }
  validateTask(queue, taskId);
  if (!maintenance || maintenance.schema_version !== 1 || typeof maintenance !== "object" || Array.isArray(maintenance)) {
    throw new Error("Verified maintenance evidence schema is invalid.");
  }
  return {
    dispatcher_run_id: Number(runId),
    task_id: taskId,
    queue_bytes: loaded[FILES.queue].byteLength,
    maintenance_bytes: loaded[FILES.maintenance].byteLength,
  };
}

export function validateDispatcherRun(run, expectedRunId, expectedRepository) {
  if (!run || typeof run !== "object" || Array.isArray(run)) {
    throw new Error("Dispatcher workflow run metadata is invalid.");
  }
  if (!Number.isSafeInteger(Number(expectedRunId)) || Number(expectedRunId) < 1 ||
      run.id !== Number(expectedRunId)) {
    throw new Error("Dispatcher workflow run ID does not match the requested artifact source.");
  }
  const expectedOwner = String(expectedRepository || "").split("/")[0].toLowerCase();
  const isOwnerAiAgentTeamQueueRun =
    run.name === "AI Agent Team" &&
    run.path === ".github/workflows/ai-agent-team.yml" &&
    ["schedule", "workflow_dispatch"].includes(run.event) &&
    typeof run.actor?.login === "string" &&
    run.actor.login.toLowerCase() === expectedOwner;
  if (!isOwnerAiAgentTeamQueueRun ||
      run.head_branch !== "main" ||
      !["in_progress", "completed"].includes(run.status) ||
      !/^[a-f0-9]{40}$/i.test(run.head_sha || "") ||
      run.repository?.full_name !== expectedRepository) {
    throw new Error("Artifact source is not an owner-authorized main-branch AI Agent Team queue run.");
  }
  return {
    run_id: run.id,
    workflow: run.name,
    branch: run.head_branch,
    event: run.event,
    status: run.status,
    head_sha: run.head_sha,
  };
}

async function main() {
  const [command, ...argv] = process.argv.slice(2);
  const values = parseArgs(argv);
  if (command === "pack") {
    const result = await packContext({
      queuePath: required(values, "queue"),
      maintenancePath: required(values, "maintenance"),
      outputDir: required(values, "output"),
      runId: required(values, "run-id"),
      taskId: required(values, "task-id"),
    });
    console.log(JSON.stringify(result));
    return;
  }
  if (command === "verify") {
    const result = await verifyContext({
      inputDir: required(values, "input"),
      runId: required(values, "run-id"),
      taskId: required(values, "task-id"),
    });
    console.log(JSON.stringify(result));
    return;
  }
  if (command === "verify-run") {
    const raw = await fs.readFile(required(values, "run-json"), "utf8");
    let run;
    try {
      run = JSON.parse(raw);
    } catch {
      throw new Error("Dispatcher workflow run response is not valid JSON.");
    }
    const result = validateDispatcherRun(
      run,
      required(values, "run-id"),
      required(values, "repository"),
    );
    console.log(JSON.stringify(result));
    return;
  }
  throw new Error("Command must be pack, verify, or verify-run.");
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main().catch((error) => {
    console.error("AGENT_CONTEXT_ARTIFACT_ERROR " + String(error?.message || error).slice(0, 500));
    process.exitCode = 1;
  });
}
