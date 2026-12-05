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
