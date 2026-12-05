import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";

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
  let operationError;
  try {
    await fs.writeFile(temporaryPath, bytes, { mode: 0o600, flag: "wx" });
    await rename(temporaryPath, filePath);
  } catch (error) {
    operationError = error;
    throw error;
  } finally {
    try {
      await fs.rm(temporaryPath, { force: true });
    } catch (cleanupError) {
      if (cleanupError.code !== "ENOENT") {
        if (operationError) {
          throw new AggregateError([operationError, cleanupError], "Atomic file write failed and temporary-file cleanup also failed.");
        }
        throw cleanupError;
      }
    }
  }
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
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

export async function recoverQueueStatePair(
  queuePath,
  statePath,
  { rename = fs.rename, journalPath = path.join(path.dirname(queuePath), ".queue-state-restore-journal.json") } = {},
) {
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
      ![1, 2, 3].includes(journal.schema_version) ||
      ([2, 3].includes(journal.schema_version) && !["prepared", "committed"].includes(journal.phase)) ||
      (journal.schema_version === 3 && (!/^[a-f0-9]{64}$/.test(journal.queue_sha256 || "") || !/^[a-f0-9]{64}$/.test(journal.state_sha256 || ""))) ||
      journal.queue_file !== path.basename(queuePath) ||
      journal.state_file !== path.basename(statePath)) {
    throw new Error("Queue/state recovery journal does not match the expected files; refusing to continue.");
  }

  const originalQueue = decodeJournalBytes(journal.original_queue, "queue");
  const originalState = decodeJournalBytes(journal.original_state, "state");
  if ([2, 3].includes(journal.schema_version) && journal.phase === "committed") {
    const [currentQueue, currentState] = await Promise.all([
      fs.readFile(queuePath),
      fs.readFile(statePath),
    ]);
    if (journal.schema_version === 3 &&
        (sha256(currentQueue) !== journal.queue_sha256 || sha256(currentState) !== journal.state_sha256)) {
      throw new Error("Committed queue/state journal hashes do not match the current file pair; refusing to discard recovery evidence.");
    }
    try {
      JSON.parse(currentQueue.toString("utf8"));
      JSON.parse(currentState.toString("utf8"));
    } catch {
      throw new Error("Committed queue/state journal points to an invalid current file pair; refusing to discard recovery evidence.");
    }
    await fs.rm(journalPath, { force: true });
    return true;
  }
  if (originalQueue === null) await fs.rm(queuePath, { force: true });
  else await writeBytesAtomic(queuePath, originalQueue, rename);
  if (originalState === null) await fs.rm(statePath, { force: true });
  else await writeBytesAtomic(statePath, originalState, rename);
  await fs.rm(journalPath, { force: true });
  return true;
}

export async function writeQueueStatePair(
  queuePath,
  queue,
  statePath,
  state,
  { rename = fs.rename, journalPath = path.join(path.dirname(queuePath), ".queue-state-restore-journal.json") } = {},
) {
  if (path.dirname(queuePath) !== path.dirname(statePath) || queuePath === statePath) {
    throw new Error("Queue and state files must be distinct files in the same directory.");
  }
  await recoverQueueStatePair(queuePath, statePath, { rename, journalPath });

  const entries = [
    { filePath: queuePath, value: queue, bytes: Buffer.from(JSON.stringify(queue, null, 2) + "\\n", "utf8"), original: await readOriginal(queuePath) },
    { filePath: statePath, value: state, bytes: Buffer.from(JSON.stringify(state, null, 2) + "\\n", "utf8"), original: await readOriginal(statePath) },
  ];
  for (const entry of entries) {
    entry.temporaryPath = entry.filePath + "." + process.pid + "." + randomUUID() + ".tmp";
  }
  const journal = {
    schema_version: 3,
    phase: "prepared",
    queue_file: path.basename(queuePath),
    state_file: path.basename(statePath),
    original_queue: entries[0].original?.toString("base64") ?? null,
    original_state: entries[1].original?.toString("base64") ?? null,
    queue_sha256: sha256(entries[0].bytes),
    state_sha256: sha256(entries[1].bytes),
  };
  const journalTemporaryPath = journalPath + "." + process.pid + "." + randomUUID() + ".tmp";
  let journalPublished = false;
  let operationError;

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
    operationError = error;
    if (journalPublished) {
      try {
        await recoverQueueStatePair(queuePath, statePath, { rename, journalPath });
      } catch (rollbackError) {
        operationError = new AggregateError([error, rollbackError], "Queue/state write failed and journal recovery also failed.");
      }
    }
    throw operationError;
  } finally {
    const cleanupErrors = [];
    for (const temporaryPath of [...entries.map((entry) => entry.temporaryPath), journalTemporaryPath]) {
      try {
        await fs.rm(temporaryPath, { force: true });
      } catch (error) {
        if (error.code !== "ENOENT") cleanupErrors.push(error);
      }
    }
    if (cleanupErrors.length) {
      if (operationError) throw new AggregateError([operationError, ...cleanupErrors], "Queue/state write failed and temporary-file cleanup was incomplete.");
      throw new AggregateError(cleanupErrors, "Queue/state temporary-file cleanup failed.");
    }
  }
}
