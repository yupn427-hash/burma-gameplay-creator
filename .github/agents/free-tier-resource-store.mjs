import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { applyFailure, createResourceLedger, validateResourceLedger } from "./free-tier-resource-manager.mjs";

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function hydrateAgentState(input, { now = Date.now() } = {}) {
  if (!isObject(input) || input.schema_version !== 1) throw new Error("Unsupported or invalid agent state schema.");
  const state = clone(input);
  if (state.resources !== undefined && state.resources !== null) {
    validateResourceLedger(state.resources);
    return state;
  }

  let resources = createResourceLedger({ now });
  const legacyQuota = state.quota;
  if (legacyQuota !== undefined && legacyQuota !== null) {
    if (!isObject(legacyQuota)) throw new Error("Legacy quota state must be an object.");
    if (legacyQuota.policy && legacyQuota.policy !== "free-tier-only") throw new Error("Legacy quota policy is not free-tier-only.");
    if (legacyQuota.retry_after) {
      resources = applyFailure(resources, {
        provider: "gemini",
        kind: "legacy_quota_wait",
        retry_after: legacyQuota.retry_after,
        at: now,
      });
    } else if (legacyQuota.last_error) {
      resources = applyFailure(resources, {
        provider: "gemini",
        kind: "provider_error",
        at: now,
      });
    }
  }
  state.resources = resources;
  return state;
}

export async function readAgentState(filePath, { now = Date.now() } = {}) {
  const raw = await fs.readFile(filePath, "utf8");
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Agent state file contains invalid JSON.");
  }
  return hydrateAgentState(parsed, { now });
}

export async function writeAgentStateAtomic(filePath, input, { now = Date.now() } = {}) {
  const state = hydrateAgentState(input, { now });
  state.resources.updated_at = new Date(typeof now === "number" ? now : Date.parse(now)).toISOString();
  validateResourceLedger(state.resources);

  const directory = path.dirname(filePath);
  const temporaryPath = path.join(directory, "." + path.basename(filePath) + "." + process.pid + "." + randomUUID() + ".tmp");
  const serialized = JSON.stringify(state, null, 2) + "\n";
  let handle;
  try {
    handle = await fs.open(temporaryPath, "wx", 0o600);
    await handle.writeFile(serialized, "utf8");
    await handle.sync();
    await handle.close();
    handle = null;
    await fs.rename(temporaryPath, filePath);
  } catch (error) {
    if (handle) await handle.close().catch(() => {});
    await fs.rm(temporaryPath, { force: true }).catch(() => {});
    throw error;
  }
  return state;
}
