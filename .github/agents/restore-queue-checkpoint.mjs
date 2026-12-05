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

async function writeBytesAtomic(filePath, bytes, rename = fs.rename) {
  const temporaryPath = filePath + "." + process.pid + "." + randomUUID() + ".tmp";
  try {
    await fs.writeFile(temporaryPath, bytes, { mode: 0o600, flag: "wx" });
    await rename(temporaryPath, filePath);
  } finally {
    await fs.rm(temporaryPath, { force: true }).catch(() => {});
  }
}

function decodeJournalBytes(value, label) {
  if (value === null) return null;
  if (typeof value !== "string" || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new Error("Queue/state recovery journal contains invalid " + label + " bytes.");
  }
  const bytes = Buffer.from(value, "base64");
  if (bytes.toString("base64") !== value) throw new Error("Queue/state recovery journal contains invalid " + label + " bytes.");
  return bytes;
}

export async function recoverQueueStatePair(queuePath, statePath, { rename = fs.rename, journalPath = path.join(path.dirname(queuePath), ".queue-state-restore-journal.json") } = {}) {
  let raw;
  try {
    raw = await fs.readFile(journalPath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }

  let journal;
  try {
    journal = JSON.parse(raw);
  } catch {
    throw new Error("Queue/state recovery journal is not valid JSON; refusing to continue.");
  }
  if (!journal ||
      ![1, 2].includes(journal.schema_version) ||
      (journal.schema_version === 2 && !["prepared", "committed"].includes(journal.phase)) ||
      journal.queue_file !== path.basename(queuePath) ||
      journal.state_file !== path.basename(statePath)) {
    throw new Error("Queue/state recovery journal does not match the expected files; refusing to continue.");
  }

  if (journal.schema_version === 2 && journal.phase === "committed") {
    await fs.rm(journalPath, { force: true });
    return true;
  }

  const originalQueue = decodeJournalBytes(journal.original_queue, "queue");
  const originalState = decodeJournalBytes(journal.original_state, "state");
  if (originalQueue === null) await fs.rm(queuePath, { force: true });
  else await writeBytesAtomic(queuePath, originalQueue, rename);
  if (originalState === null) await fs.rm(statePath, { force: true });
  else await writeBytesAtomic(statePath, originalState, rename);
  await fs.rm(journalPath, { force: true });
  return true;
}

export async function writeQueueStatePair(queuePath, queue, statePath, state, { rename = fs.rename, journalPath = path.join(path.dirname(queuePath), ".queue-state-restore-journal.json") } = {}) {
  if (path.dirname(queuePath) !== path.dirname(statePath) || queuePath === statePath) {
    throw new Error("Queue and state files must be distinct files in the same directory.");
  }
  await recoverQueueStatePair(queuePath, statePath, { rename, journalPath });

  const entries = [
    { filePath: queuePath, value: queue, original: await readOriginal(queuePath) },
    { filePath: statePath, value: state, original: await readOriginal(statePath) },
  ];
  for (const entry of entries) {
    entry.temporaryPath = entry.filePath + "." + process.pid + "." + randomUUID() + ".tmp";
  }
  const journal = {
    schema_version: 2,
    phase: "prepared",
    queue_file: path.basename(queuePath),
    state_file: path.basename(statePath),
    original_queue: entries[0].original?.toString("base64") ?? null,
    original_state: entries[1].original?.toString("base64") ?? null,
  };
  const journalTemporaryPath = journalPath + "." + process.pid + "." + randomUUID() + ".tmp";
  let journalPublished = false;

  try {
    for (const entry of entries) {
      await fs.writeFile(entry.temporaryPath, JSON.stringify(entry.value, null, 2) + "\n", {
        encoding: "utf8", mode: 0o600, flag: "wx",
      });
    }
    await fs.writeFile(journalTemporaryPath, JSON.stringify(journal) + "\n", {
      encoding: "utf8", mode: 0o600, flag: "wx",
    });
    await rename(journalTemporaryPath, journalPath);
    journalPublished = true;

    await rename(entries[0].temporaryPath, entries[0].filePath);
    await rename(entries[1].temporaryPath, entries[1].filePath);
    await writeBytesAtomic(
      journalPath,
      Buffer.from(JSON.stringify({ ...journal, phase: "committed" }) + "\n", "utf8"),
      rename,
    );
    await fs.rm(journalPath, { force: true });
    journalPublished = false;
  } catch (error) {
    if (journalPublished) {
      try {
        await recoverQueueStatePair(queuePath, statePath, { rename, journalPath });
      } catch (rollbackError) {
        throw new AggregateError([error, rollbackError], "Queue/state restore failed and journal recovery also failed.");
      }
    }
    throw error;
  } finally {
    await Promise.all([
      ...entries.map((entry) => fs.rm(entry.temporaryPath, { force: true }).catch(() => {})),
      fs.rm(journalTemporaryPath, { force: true }).catch(() => {}),
    ]);
  }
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
