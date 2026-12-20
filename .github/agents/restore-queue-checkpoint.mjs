import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { migrateState, validateState } from "./resource-ledger-state.mjs";
import { validateTaskQueue } from "./task-queue.mjs";
import { recoverQueueStatePair, writeQueueStatePair } from "./queue-state-persistence.mjs";

export { recoverQueueStatePair, writeQueueStatePair };

export const TRUSTED_CHECKPOINT_LOGIN = "github-actions[bot]";
const LEGACY_CHECKPOINT_PATTERN = /<!-- agent-queue-state-v1:([A-Za-z0-9+/]+={0,2}) -->/g;
const COMPRESSED_CHECKPOINT_PATTERN = /<!-- agent-queue-state-v2:([a-f0-9]{64}):([A-Za-z0-9+/]+={0,2}) -->/g;
const MAX_CHECKPOINT_COMPRESSED_BYTES = 1024 * 1024;
const MAX_CHECKPOINT_JSON_BYTES = 6 * 1024 * 1024;

function flattenComments(value) {
  if (!Array.isArray(value)) throw new Error("Issue comments response must be an array.");
  return value.flat(Infinity);
}

export function selectLatestTrustedCheckpoint(comments) {
  const candidates = flattenComments(comments).filter((comment) =>
    comment?.user?.login === TRUSTED_CHECKPOINT_LOGIN &&
    comment?.user?.type === "Bot" &&
    typeof comment.body === "string" &&
    (comment.body.includes("<!-- agent-queue-state-v1:") || comment.body.includes("<!-- agent-queue-state-v2:"))
  );
  return candidates.length ? candidates[candidates.length - 1] : null;
}

function hasVerifiedReleaseEvidence(task) {
  const evidence = task.release_evidence;
  if (task.completion_version !== 2 ||
      !evidence || typeof evidence !== "object" || Array.isArray(evidence) ||
      evidence.schema_version !== 1 ||
      typeof evidence.pr_head_sha !== "string" || !evidence.pr_head_sha.trim() ||
      typeof evidence.merge_commit_sha !== "string" || !evidence.merge_commit_sha.trim() ||
      evidence.merge_commit_sha !== task.commit_sha ||
      !evidence.pr_workflows || typeof evidence.pr_workflows !== "object" || Array.isArray(evidence.pr_workflows) ||
      !Object.hasOwn(evidence.pr_workflows, "CI") ||
      !Object.hasOwn(evidence.pr_workflows, "Browser E2E") ||
      !Number.isSafeInteger(evidence.main_ci_run_id) || evidence.main_ci_run_id < 1 ||
      !Number.isSafeInteger(evidence.deployment_run_id) || evidence.deployment_run_id < 1 ||
      evidence.deployment_conclusion !== "success" ||
      !evidence.deployment_health_steps ||
      !Number.isSafeInteger(evidence.deployment_health_steps.worker_health?.number) ||
      evidence.deployment_health_steps.worker_health.number < 1 ||
      evidence.deployment_health_steps.worker_health.conclusion !== "success" ||
      !Number.isSafeInteger(evidence.deployment_health_steps.homepage_smoke?.number) ||
      evidence.deployment_health_steps.homepage_smoke.number < 1 ||
      evidence.deployment_health_steps.homepage_smoke.conclusion !== "success") {
    return false;
  }

  return Object.entries(evidence.pr_workflows).every(([name, run]) =>
    Boolean(name && run &&
      Number.isSafeInteger(run.run_id) && run.run_id > 0 &&
      run.head_sha === evidence.pr_head_sha &&
      Number.isSafeInteger(run.run_number) && run.run_number > 0)
  );
}

export function normalizeQueueDefaults(queue, { now = Date.now() } = {}) {
  if (!queue || typeof queue !== "object" || !Array.isArray(queue.tasks)) {
    throw new Error("Invalid queue for default normalization.");
  }
  const updatedAt = new Date(now).toISOString();
  let normalized = 0;
  for (const task of queue.tasks) {
    if (!task || typeof task !== "object" || Array.isArray(task)) continue;
    if (!Object.hasOwn(task, "retry_after")) {
      task.retry_after = null;
      normalized++;
      continue;
    }
    if (task.retry_after !== null &&
        (typeof task.retry_after !== "string" || !Number.isFinite(Date.parse(task.retry_after)))) {
      if (task.status === "retry_wait") {
        throw new Error("Invalid retry_after for " + String(task.id || "unknown task") + "; refusing to discard an active retry delay.");
      }
      task.retry_after = null;
      normalized++;
    }
  }
  if (normalized > 0) queue.updated_at = updatedAt;
  return normalized;
}

export function normalizeLegacyCompletedTasks(queue, { now = Date.now() } = {}) {
  if (!queue || typeof queue !== "object" || !Array.isArray(queue.tasks)) {
    throw new Error("Invalid queue for legacy completion normalization.");
  }

  const updatedAt = new Date(now).toISOString();
  let normalized = 0;
  for (const task of queue.tasks) {
    if (task?.status !== "completed" || !task.issue_url || hasVerifiedReleaseEvidence(task)) continue;

    if (typeof task.checkpoint !== "string" || !task.checkpoint.trim()) {
      throw new Error("Invalid checkpoint for " + String(task.id || "unknown task") + " during legacy completion normalization.");
    }
    task.status = "awaiting_validation";
    delete task.completed_at;
    delete task.completion_version;
    delete task.release_evidence;
    delete task.evidence;
    task.release_evidence_pending = [
      "Legacy completed checkpoint has no complete verified release evidence; exact-SHA reconciliation is required.",
    ];
    task.checkpoint += " Legacy completion status was downgraded to awaiting_validation until exact-SHA release evidence is revalidated.";
    task.updated_at = updatedAt;
    normalized++;
  }

  if (normalized > 0) queue.updated_at = updatedAt;
  return normalized;
}

export function prepareQueueCheckpoint(comments, { now = Date.now() } = {}) {
  const comment = selectLatestTrustedCheckpoint(comments);
  if (!comment) return null;

  const legacyMatches = [...comment.body.matchAll(LEGACY_CHECKPOINT_PATTERN)];
  const compressedMatches = [...comment.body.matchAll(COMPRESSED_CHECKPOINT_PATTERN)];
  if (legacyMatches.length + compressedMatches.length !== 1) {
    throw new Error("Trusted queue checkpoint must contain exactly one valid payload marker.");
  }

  let bytes;
  if (compressedMatches.length === 1) {
    const [, expectedHash, encoded] = compressedMatches[0];
    const compressedBytes = Buffer.from(encoded, "base64");
    if (compressedBytes.byteLength === 0 || compressedBytes.byteLength > MAX_CHECKPOINT_COMPRESSED_BYTES ||
        compressedBytes.toString("base64").replace(/=+$/, "") !== encoded.replace(/=+$/, "")) {
      throw new Error("Trusted compressed queue checkpoint contains invalid or oversized base64.");
    }
    const actualHash = createHash("sha256").update(compressedBytes).digest("hex");
    if (actualHash !== expectedHash) throw new Error("Trusted compressed queue checkpoint SHA-256 verification failed.");
    try {
      bytes = gunzipSync(compressedBytes, { maxOutputLength: MAX_CHECKPOINT_JSON_BYTES });
    } catch {
      throw new Error("Trusted compressed queue checkpoint is corrupt or exceeds the decompressed size limit.");
    }
  } else {
    const encoded = legacyMatches[0][1];
    bytes = Buffer.from(encoded, "base64");
    if (bytes.byteLength > MAX_CHECKPOINT_JSON_BYTES ||
        bytes.toString("base64").replace(/=+$/, "") !== encoded.replace(/=+$/, "")) {
      throw new Error("Trusted queue checkpoint contains invalid or oversized base64.");
    }
  }

  let saved;
  try {
    saved = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new Error("Trusted queue checkpoint contains invalid JSON.");
  }
  if (!saved || typeof saved !== "object" || Array.isArray(saved) || saved.schema_version !== 1) {
    throw new Error("Invalid durable queue checkpoint envelope.");
  }

  normalizeQueueDefaults(saved.queue, { now });
  normalizeLegacyCompletedTasks(saved.queue, { now });
  validateTaskQueue(saved.queue);
  const state = migrateState(saved.state, { now });
  validateState(state);
  return { queue: saved.queue, state, commentId: comment.id ?? null };
}

function timestampValue(value) {
  const parsed = Date.parse(String(value || ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function cloneOptional(value) {
  return value === undefined ? undefined : structuredClone(value);
}

const TASK_DEFINITION_FIELDS = [
  "title",
  "description",
  "priority",
  "dependencies",
  "acceptance_criteria",
  "goal_id",
  "goal_title",
  "goal_outcome",
  "risk",
  "estimated_files",
  "definition_of_done",
  "source_proposal_id",
  "source_proposal_kind",
  "source_task_id",
  "signal_type",
  "maintenance_signal_key",
  "source_evidence_id",
];

const TASK_RUNTIME_FIELDS = [
  "status",
  "attempt_count",
  "retry_after",
  "checkpoint",
  "issue_url",
  "pr_url",
  "commit_sha",
  "evidence",
  "blocked_reason",
  "last_error",
  "last_failure_comment_id",
  "claimed_by",
  "started_at",
  "updated_at",
  "completed_at",
  "completion_version",
  "release_evidence_pending",
  "release_evidence",
];

function isVerifiedCompletedTask(task) {
  return task?.status === "completed" &&
    (!task.issue_url || task.completion_version === 2 || task.completion_version === 3);
}

function mergeTask(seedTask, checkpointTask) {
  const seedAt = timestampValue(seedTask.updated_at);
  const checkpointAt = timestampValue(checkpointTask.updated_at);
  const seedCompleted = isVerifiedCompletedTask(seedTask);
  const checkpointCompleted = isVerifiedCompletedTask(checkpointTask);
  const runtimeSource = seedCompleted !== checkpointCompleted
    ? (seedCompleted ? seedTask : checkpointTask)
    : seedAt > checkpointAt ? seedTask : checkpointTask;
  const merged = {
    ...structuredClone(checkpointTask),
    ...structuredClone(seedTask),
  };

  for (const field of TASK_DEFINITION_FIELDS) {
    if (seedTask[field] !== undefined) merged[field] = cloneOptional(seedTask[field]);
    else if (checkpointTask[field] !== undefined) merged[field] = cloneOptional(checkpointTask[field]);
    else delete merged[field];
  }

  for (const field of TASK_RUNTIME_FIELDS) {
    if (runtimeSource[field] !== undefined) merged[field] = cloneOptional(runtimeSource[field]);
    else delete merged[field];
  }

  const createdAtValues = [seedTask.created_at, checkpointTask.created_at]
    .map(timestampValue)
    .filter((value) => value > 0);
  if (createdAtValues.length > 0) {
    merged.created_at = new Date(Math.min(...createdAtValues)).toISOString();
  }
  return merged;
}

function mergeProviderRecords(seedResources, checkpointResources) {
  const seedProviders = seedResources?.providers && typeof seedResources.providers === "object"
    ? seedResources.providers
    : {};
  const checkpointProviders = checkpointResources?.providers && typeof checkpointResources.providers === "object"
    ? checkpointResources.providers
    : {};
  const names = new Set([...Object.keys(seedProviders), ...Object.keys(checkpointProviders)]);
  const providers = {};

  for (const name of names) {
    const seedProvider = seedProviders[name];
    const checkpointProvider = checkpointProviders[name];
    if (!seedProvider) {
      providers[name] = structuredClone(checkpointProvider);
      continue;
    }
    if (!checkpointProvider) {
      providers[name] = structuredClone(seedProvider);
      continue;
    }
    const seedAt = timestampValue(seedProvider.updated_at);
    const checkpointAt = timestampValue(checkpointProvider.updated_at);
    const runtime = seedAt > checkpointAt ? seedProvider : checkpointProvider;
    providers[name] = {
      ...structuredClone(runtime),
      provider: seedProvider.provider ?? checkpointProvider.provider,
      model: seedProvider.model ?? checkpointProvider.model,
      tier: seedProvider.tier ?? checkpointProvider.tier,
      limits: cloneOptional(seedProvider.limits ?? checkpointProvider.limits),
    };
  }
  return providers;
}

export function mergeQueueCheckpointWithSeed(checkpoint, seedQueue, seedState, { now = Date.now() } = {}) {
  if (!checkpoint || typeof checkpoint !== "object" ||
      !checkpoint.queue || typeof checkpoint.queue !== "object" ||
      !checkpoint.state || typeof checkpoint.state !== "object") {
    throw new Error("Queue checkpoint merge requires a validated checkpoint pair.");
  }
  if (!seedQueue || typeof seedQueue !== "object" || Array.isArray(seedQueue) ||
      !seedState || typeof seedState !== "object" || Array.isArray(seedState)) {
    throw new Error("Queue checkpoint merge requires a complete repository seed pair.");
  }

  const checkpointQueue = structuredClone(checkpoint.queue);
  const seedQueueCopy = structuredClone(seedQueue);
  normalizeQueueDefaults(checkpointQueue, { now });
  normalizeLegacyCompletedTasks(checkpointQueue, { now });
  validateTaskQueue(checkpointQueue);
  normalizeQueueDefaults(seedQueueCopy, { now });
  normalizeLegacyCompletedTasks(seedQueueCopy, { now });
  validateTaskQueue(seedQueueCopy);

  const checkpointState = migrateState(structuredClone(checkpoint.state), { now });
  const seedStateCopy = migrateState(structuredClone(seedState), { now });
  validateState(checkpointState);
  validateState(seedStateCopy);

  const checkpointQueueAt = timestampValue(checkpointQueue.updated_at);
  const seedQueueAt = timestampValue(seedQueueCopy.updated_at);
  const seedTasks = new Map(seedQueueCopy.tasks.map((task) => [task.id, task]));
  const mergedTasks = checkpointQueue.tasks.map((checkpointTask) => {
    const seedTask = seedTasks.get(checkpointTask.id);
    return seedTask
      ? mergeTask(seedTask, checkpointTask)
      : structuredClone(checkpointTask);
  });
  const includedIds = new Set(mergedTasks.map((task) => task.id));
  let addedSeedTasks = 0;
  for (const seedTask of seedQueueCopy.tasks) {
    if (includedIds.has(seedTask.id)) continue;
    mergedTasks.push(structuredClone(seedTask));
    includedIds.add(seedTask.id);
    addedSeedTasks += 1;
  }

  const queueBase = seedQueueAt > checkpointQueueAt ? seedQueueCopy : checkpointQueue;
  const mergedQueue = {
    ...structuredClone(queueBase),
    tasks: mergedTasks,
  };
  const latestQueueAt = Math.max(seedQueueAt, checkpointQueueAt);
  if (latestQueueAt > 0) mergedQueue.updated_at = new Date(latestQueueAt).toISOString();
  normalizeQueueDefaults(mergedQueue, { now });
  normalizeLegacyCompletedTasks(mergedQueue, { now });
  validateTaskQueue(mergedQueue);

  const checkpointStateAt = Math.max(
    timestampValue(checkpointState.last_checkpoint?.at),
    timestampValue(checkpointState.resources?.updated_at),
  );
  const seedStateAt = Math.max(
    timestampValue(seedStateCopy.last_checkpoint?.at),
    timestampValue(seedStateCopy.resources?.updated_at),
  );
  const stateBase = seedStateAt > checkpointStateAt ? seedStateCopy : checkpointState;
  const mergedState = structuredClone(stateBase);
  mergedState.safety = cloneOptional(seedStateCopy.safety ?? stateBase.safety);
  mergedState.quota = {
    ...structuredClone(stateBase.quota),
    policy: seedStateCopy.quota?.policy ?? stateBase.quota?.policy,
    daily_exhaustion: seedStateCopy.quota?.daily_exhaustion ?? stateBase.quota?.daily_exhaustion,
    monthly_exhaustion: seedStateCopy.quota?.monthly_exhaustion ?? stateBase.quota?.monthly_exhaustion,
  };
  mergedState.resources = {
    ...structuredClone(stateBase.resources),
    policy: seedStateCopy.resources?.policy ?? stateBase.resources?.policy,
    providers: mergeProviderRecords(seedStateCopy.resources, checkpointState.resources),
    updated_at: new Date(Math.max(
      timestampValue(seedStateCopy.resources?.updated_at),
      timestampValue(checkpointState.resources?.updated_at),
    ) || now).toISOString(),
  };
  validateState(mergedState);

  return {
    queue: mergedQueue,
    state: mergedState,
    addedSeedTasks,
    mergedTaskCount: mergedTasks.length,
  };
}

export function serializeQueueCheckpoint(queue, state, { now = Date.now() } = {}) {
  if (!queue || typeof queue !== "object" || Array.isArray(queue)) {
    throw new Error("Queue checkpoint serialization requires a queue object.");
  }
  if (!state || typeof state !== "object" || Array.isArray(state)) {
    throw new Error("Queue checkpoint serialization requires a state object.");
  }

  const queueCopy = structuredClone(queue);
  normalizeQueueDefaults(queueCopy, { now });
  normalizeLegacyCompletedTasks(queueCopy, { now });
  validateTaskQueue(queueCopy);
  const stateCopy = migrateState(structuredClone(state), { now });
  validateState(stateCopy);

  const payload = Buffer.from(JSON.stringify({
    schema_version: 1,
    queue: queueCopy,
    state: stateCopy,
  }), "utf8");
  if (payload.byteLength === 0 || payload.byteLength > MAX_CHECKPOINT_JSON_BYTES) {
    throw new Error("Serialized queue checkpoint exceeds the JSON size limit.");
  }

  const compressed = gzipSync(payload, { level: 9 });
  if (compressed.byteLength === 0 || compressed.byteLength > MAX_CHECKPOINT_COMPRESSED_BYTES) {
    throw new Error("Serialized queue checkpoint exceeds the compressed size limit.");
  }
  const digest = createHash("sha256").update(compressed).digest("hex");
  const marker = "<!-- agent-queue-state-v2:" + digest + ":" + compressed.toString("base64") + " -->";
  if (marker.length > 60000) {
    throw new Error("Serialized queue checkpoint exceeds the GitHub issue-comment size safety limit.");
  }
  return marker;
}

export async function restoreQueueCheckpoint(comments, { root = process.cwd(), now = Date.now() } = {}) {
  const agentsDirectory = path.join(root, ".github", "agents");
  await fs.mkdir(agentsDirectory, { recursive: true });
  const queuePath = path.join(agentsDirectory, "tasks.json");
  const statePath = path.join(agentsDirectory, "state.json");
  // Recover any interrupted previous pair write before selecting or applying a new checkpoint.
  await recoverQueueStatePair(queuePath, statePath);

  const prepared = prepareQueueCheckpoint(comments, { now });
  if (!prepared) return null;

  const readSeedFile = async (filePath) => {
    try {
      return JSON.parse(await fs.readFile(filePath, "utf8"));
    } catch (error) {
      if (error?.code === "ENOENT") return null;
      throw error;
    }
  };
  const [seedQueue, seedState] = await Promise.all([
    readSeedFile(queuePath),
    readSeedFile(statePath),
  ]);
  if ((seedQueue === null) !== (seedState === null)) {
    throw new Error("Repository queue seed pair is incomplete; refusing partial checkpoint merge.");
  }

  const merged = seedQueue && seedState
    ? mergeQueueCheckpointWithSeed(prepared, seedQueue, seedState, { now })
    : {
        queue: prepared.queue,
        state: prepared.state,
        addedSeedTasks: 0,
        mergedTaskCount: prepared.queue.tasks.length,
      };

  await writeQueueStatePair(queuePath, merged.queue, statePath, merged.state);
  return {
    commentId: prepared.commentId,
    queueTasks: merged.queue.tasks.length,
    addedSeedTasks: merged.addedSeedTasks,
    migrated: merged.state.resources !== undefined,
  };
}

async function main() {
  let raw = "";
  for await (const chunk of process.stdin) raw += chunk;
  let comments;
  try {
    comments = JSON.parse(raw);
  } catch {
    throw new Error("Issue comments response is not valid JSON.");
  }
  const restored = await restoreQueueCheckpoint(comments);
  if (!restored) {
    console.log("No trusted queue checkpoint found; using reviewed repository seed files.");
    return;
  }
  console.log("Restored and validated trusted queue checkpoint (" + restored.queueTasks + " tasks).");
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}
