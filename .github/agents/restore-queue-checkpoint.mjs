import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { migrateState, validateState } from "./resource-ledger-state.mjs";
import { validateTaskQueue } from "./task-queue.mjs";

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

async function readOriginal(filePath) {
  try {
    return await fs.readFile(filePath);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

export async function writeQueueStatePair(queuePath, queue, statePath, state, { rename = fs.rename } = {}) {
  const entries = [
    { filePath: queuePath, value: queue, original: await readOriginal(queuePath) },
    { filePath: statePath, value: state, original: await readOriginal(statePath) },
  ];
  for (const entry of entries) {
    entry.temporaryPath = entry.filePath + "." + process.pid + "." + randomUUID() + ".tmp";
  }

  let queueCommitted = false;
  let rollbackPath;
  try {
    for (const entry of entries) {
      await fs.writeFile(entry.temporaryPath, JSON.stringify(entry.value, null, 2) + "\n", {
        encoding: "utf8", mode: 0o600, flag: "wx",
      });
    }
    await rename(entries[0].temporaryPath, entries[0].filePath);
    queueCommitted = true;
    await rename(entries[1].temporaryPath, entries[1].filePath);
  } catch (error) {
    if (queueCommitted) {
      try {
        if (entries[0].original === null) {
          await fs.rm(entries[0].filePath, { force: true });
        } else {
          rollbackPath = entries[0].filePath + "." + process.pid + "." + randomUUID() + ".rollback";
          await fs.writeFile(rollbackPath, entries[0].original, { mode: 0o600, flag: "wx" });
          await rename(rollbackPath, entries[0].filePath);
        }
      } catch (rollbackError) {
        throw new AggregateError([error, rollbackError], "Queue/state restore failed and queue rollback also failed.");
      }
    }
    throw error;
  } finally {
    await Promise.all([
      ...entries.map((entry) => fs.rm(entry.temporaryPath, { force: true }).catch(() => {})),
      rollbackPath ? fs.rm(rollbackPath, { force: true }).catch(() => {}) : Promise.resolve(),
    ]);
  }
}

export async function restoreQueueCheckpoint(comments, { root = process.cwd(), now = Date.now() } = {}) {
  const prepared = prepareQueueCheckpoint(comments, { now });
  if (!prepared) return null;

  const agentsDirectory = path.join(root, ".github", "agents");
  await fs.mkdir(agentsDirectory, { recursive: true });
  await writeQueueStatePair(
    path.join(agentsDirectory, "tasks.json"), prepared.queue,
    path.join(agentsDirectory, "state.json"), prepared.state,
  );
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
