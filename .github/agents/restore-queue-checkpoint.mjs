import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { migrateState, validateState } from "./resource-ledger-state.mjs";
import { validateTaskQueue } from "./task-queue.mjs";
import { recoverQueueStatePair, writeQueueStatePair } from "./queue-state-persistence.mjs";

export { recoverQueueStatePair, writeQueueStatePair };

export const TRUSTED_CHECKPOINT_LOGIN = "github-actions[bot]";
const CHECKPOINT_PATTERN = /<!-- agent-queue-state-v1:([A-Za-z0-9+/]+={0,2}) -->/g;

function flattenComments(value) {
  if (!Array.isArray(value)) throw new Error("Issue comments response must be an array.");
  return value.flat(Infinity);
}

export function selectLatestTrustedCheckpoint(comments) {
  const candidates = flattenComments(comments).filter((comment) =>
    comment?.user?.login === TRUSTED_CHECKPOINT_LOGIN &&
    comment?.user?.type === "Bot" &&
    typeof comment.body === "string" &&
    comment.body.includes("<!-- agent-queue-state-v1:")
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

  const matches = [...comment.body.matchAll(CHECKPOINT_PATTERN)];
  if (matches.length !== 1) throw new Error("Trusted queue checkpoint must contain exactly one valid payload marker.");
  const encoded = matches[0][1];
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.toString("base64").replace(/=+$/, "") !== encoded.replace(/=+$/, "")) {
    throw new Error("Trusted queue checkpoint contains invalid base64.");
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

  normalizeLegacyCompletedTasks(saved.queue, { now });
  validateTaskQueue(saved.queue);
  const state = migrateState(saved.state, { now });
  validateState(state);
  return { queue: saved.queue, state, commentId: comment.id ?? null };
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

  await writeQueueStatePair(queuePath, prepared.queue, statePath, prepared.state);
  return { commentId: prepared.commentId, queueTasks: prepared.queue.tasks.length, migrated: prepared.state.resources !== undefined };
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
