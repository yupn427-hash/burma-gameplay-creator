import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

export const STATE_SCHEMA_VERSION = 1;
export const RESOURCE_SCHEMA_VERSION = 1;
export const FREE_TIER_POLICY = "free-tier-only";
export const MAX_EVENTS = 100;
export const MAX_STATE_BYTES = 50_000;
export const MAX_ERROR_CHARS = 1000;

const LIMIT_FIELDS = ["daily_calls", "monthly_calls", "daily_tokens", "monthly_tokens"];
const RETRYABLE_FAILURE_KINDS = new Set(["daily_quota", "monthly_quota", "rate_limit", "transient_error", "legacy_quota_wait"]);
const VALID_FAILURE_KINDS = new Set([...RETRYABLE_FAILURE_KINDS, "provider_error"]);

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function iso(ms) {
  return new Date(ms).toISOString();
}

function parseTime(value, label = "timestamp") {
  const ms = value instanceof Date ? value.getTime() : typeof value === "number" ? value : Date.parse(String(value));
  if (!Number.isFinite(ms)) throw new Error("Invalid " + label + ".");
  return ms;
}

function requireNonNegativeInteger(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(label + " must be a non-negative integer.");
  return value;
}

function requirePositiveInteger(value, label) {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(label + " must be a positive integer.");
  return value;
}

function requireString(value, label) {
  if (typeof value !== "string" || !value.trim()) throw new Error(label + " must be a non-empty string.");
  return value;
}

export function redactResourceMessage(value) {
  return String(value ?? "")
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED]")
    .replace(/\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{12,}\b/g, "[REDACTED]")
    .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, "[REDACTED]")
    .replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, "[REDACTED]")
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED]")
    .replace(/\b(api[_-]?key|token|secret|password)\b\s*[:=]\s*[^\s,;]+/gi, "$1=[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .slice(0, MAX_ERROR_CHARS);
}

function validateLimits(limits, label) {
  if (limits === null || limits === undefined) return null;
  if (!isObject(limits)) throw new Error(label + " must be an object or null.");
  for (const field of LIMIT_FIELDS) {
    if (!(field in limits)) throw new Error(label + "." + field + " is required.");
    requireNonNegativeInteger(limits[field], label + "." + field);
  }
  return true;
}

function validateUsageWindow(window, label) {
  if (!isObject(window)) throw new Error(label + " must be an object.");
  requireNonNegativeInteger(window.calls, label + ".calls");
  requireNonNegativeInteger(window.tokens, label + ".tokens");
  const start = parseTime(window.window_start, label + ".window_start");
  const reset = parseTime(window.resets_at, label + ".resets_at");
  if (reset <= start) throw new Error(label + ".resets_at must be after window_start.");
  return true;
}

function validateProvider(provider, key) {
  if (!isObject(provider)) throw new Error("Provider " + key + " must be an object.");
  requireString(provider.provider, "Provider " + key + ".provider");
  if (provider.provider !== key) throw new Error("Provider key mismatch: " + key + ".");
  requireString(provider.model, "Provider " + key + ".model");
  if (provider.tier !== "free") throw new Error("Provider " + key + " must be on the free tier.");
  if (provider.paid === true) throw new Error("Provider " + key + " cannot use a paid fallback.");
  validateLimits(provider.limits, "Provider " + key + ".limits");
  if (!isObject(provider.usage)) throw new Error("Provider " + key + ".usage must be an object.");
  validateUsageWindow(provider.usage.daily, "Provider " + key + ".usage.daily");
  validateUsageWindow(provider.usage.monthly, "Provider " + key + ".usage.monthly");
  if (provider.retry_after !== null && provider.retry_after !== undefined) {
    parseTime(provider.retry_after, "Provider " + key + ".retry_after");
  }
  if (provider.last_error !== null && provider.last_error !== undefined && typeof provider.last_error !== "string") {
    throw new Error("Provider " + key + ".last_error must be a string or null.");
  }
  if (provider.last_failure_kind !== null && provider.last_failure_kind !== undefined && typeof provider.last_failure_kind !== "string") {
    throw new Error("Provider " + key + ".last_failure_kind must be a string or null.");
  }
  if (provider.last_failure_kind !== null && provider.last_failure_kind !== undefined && !VALID_FAILURE_KINDS.has(provider.last_failure_kind)) {
    throw new Error("Provider " + key + ".last_failure_kind is not recognized.");
  }
  parseTime(provider.updated_at, "Provider " + key + ".updated_at");
  return true;
}

function validateEvent(event, index) {
  if (!isObject(event)) throw new Error("Event " + index + " must be an object.");
  requireString(event.idempotency_key, "Event " + index + ".idempotency_key");
  if (!["usage", "failure"].includes(event.type)) throw new Error("Event " + index + ".type must be usage or failure.");
  requireString(event.provider, "Event " + index + ".provider");
  parseTime(event.at, "Event " + index + ".at");
  if (event.model !== undefined && typeof event.model !== "string") throw new Error("Event " + index + ".model must be a string.");
  for (const field of ["calls", "input_tokens", "output_tokens"]) {
    if (event[field] !== undefined) requireNonNegativeInteger(event[field], "Event " + index + "." + field);
  }
  if (event.type === "usage") requirePositiveInteger(event.calls, "Event " + index + ".calls");
  if (event.type === "failure") requireString(event.failure_kind, "Event " + index + ".failure_kind");
  return true;
}

export function assertFreeTierOnly(resources) {
  if (!isObject(resources) || resources.policy !== FREE_TIER_POLICY) {
    throw new Error("Resource ledger policy must be free-tier-only.");
  }
  for (const [key, provider] of Object.entries(resources.providers || {})) {
    if (!isObject(provider) || provider.tier !== "free" || provider.paid === true) {
      throw new Error("Provider " + key + " must remain on the free tier.");
    }
  }
  return true;
}

export function validateResourceLedger(resources) {
  if (!isObject(resources)) throw new Error("Invalid state.resources: ledger must be an object.");
  if (resources.schema_version !== RESOURCE_SCHEMA_VERSION) throw new Error("Invalid state.resources: unsupported schema_version.");
  if (resources.policy !== FREE_TIER_POLICY) throw new Error("Invalid state.resources: policy must be free-tier-only.");
  parseTime(resources.updated_at, "state.resources.updated_at");
  if (!isObject(resources.providers)) throw new Error("Invalid state.resources: providers must be an object.");
  if (!Array.isArray(resources.events)) throw new Error("Invalid state.resources: events must be an array.");
  if (resources.events.length > MAX_EVENTS) throw new Error("Invalid state.resources: too many events.");
  for (const [key, provider] of Object.entries(resources.providers)) validateProvider(provider, key);
  resources.events.forEach((event, index) => validateEvent(event, index));
  assertFreeTierOnly(resources);
  return true;
}

export function nextDailyReset(at) {
  const date = new Date(parseTime(at, "at"));
  date.setUTCHours(24, 0, 0, 0);
  return date.getTime();
}

export function nextMonthlyReset(at) {
  const date = new Date(parseTime(at, "at"));
  date.setUTCDate(1);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCMonth(date.getUTCMonth() + 1);
  return date.getTime();
}

export function createResources({ now = Date.now() } = {}) {
  const at = parseTime(now, "now");
  return {
    schema_version: RESOURCE_SCHEMA_VERSION,
    policy: FREE_TIER_POLICY,
    updated_at: iso(at),
    providers: {},
    events: [],
  };
}

function legacyProvider(legacyQuota, at) {
  const retry = legacyQuota.retry_after === undefined || legacyQuota.retry_after === null
    ? null
    : iso(parseTime(legacyQuota.retry_after, "state.quota.retry_after"));
  if (legacyQuota.last_error !== undefined && legacyQuota.last_error !== null && typeof legacyQuota.last_error !== "string") {
    throw new Error("state.quota.last_error must be a string or null.");
  }
  const lastError = legacyQuota.last_error === undefined || legacyQuota.last_error === null ? null : redactResourceMessage(legacyQuota.last_error);
  if (retry === null && lastError === null) return null;
  return {
    provider: "gemini",
    model: "unknown",
    tier: "free",
    limits: null,
    usage: {
      daily: { calls: 0, tokens: 0, window_start: iso(at), resets_at: iso(nextDailyReset(at)) },
      monthly: { calls: 0, tokens: 0, window_start: iso(at), resets_at: iso(nextMonthlyReset(at)) },
    },
    retry_after: retry,
    last_error: lastError,
    last_failure_kind: retry ? "legacy_quota_wait" : "provider_error",
    updated_at: iso(at),
  };
}

export function migrateState(state, { now = Date.now() } = {}) {
  if (!isObject(state)) throw new Error("State must be an object.");
  if (state.schema_version !== STATE_SCHEMA_VERSION) throw new Error("Unsupported state schema_version.");
  const next = structuredClone(state);
  if (next.resources !== undefined) {
    validateState(next);
    return next;
  }
  const at = parseTime(now, "now");
  const resources = createResources({ now: at });
  if (next.quota !== undefined) {
    if (!isObject(next.quota)) throw new Error("state.quota must be an object when present.");
    if (next.quota.policy !== undefined && next.quota.policy !== FREE_TIER_POLICY) {
      throw new Error("Legacy state.quota.policy must be free-tier-only.");
    }
    const provider = legacyProvider(next.quota, at);
    if (provider) resources.providers.gemini = provider;
  }
  next.resources = resources;
  validateState(next);
  return next;
}

export function validateState(state) {
  if (!isObject(state)) throw new Error("State must be an object.");
  if (state.schema_version !== STATE_SCHEMA_VERSION) throw new Error("Unsupported state schema_version.");
  if (!isObject(state.resources)) throw new Error("state.resources must be an object.");
  validateResourceLedger(state.resources);
  if (state.quota !== undefined) {
    if (!isObject(state.quota)) throw new Error("state.quota must be an object when present.");
    if (state.quota.policy !== undefined && state.quota.policy !== FREE_TIER_POLICY) {
      throw new Error("Legacy state.quota.policy must be free-tier-only.");
    }
    if (state.quota.retry_after !== undefined && state.quota.retry_after !== null) {
      parseTime(state.quota.retry_after, "state.quota.retry_after");
    }
    if (state.quota.last_error !== undefined && state.quota.last_error !== null && typeof state.quota.last_error !== "string") {
      throw new Error("state.quota.last_error must be a string or null.");
    }
  }
  return true;
}

export function toLegacyQuota(resources, { provider = "gemini" } = {}) {
  validateResourceLedger(resources);
  const record = resources.providers[provider] || null;
  return {
    policy: resources.policy,
    daily_exhaustion: "persist-checkpoint-and-resume-on-next-scheduled-run",
    monthly_exhaustion: "wait-for-provider-reset-without-paid-fallback",
    last_error: record ? record.last_error : null,
    retry_after: record ? record.retry_after : null,
  };
}

export async function loadState(filePath, { now = Date.now(), migrate = true } = {}) {
  const raw = await fs.readFile(filePath, "utf8");
  if (Buffer.byteLength(raw, "utf8") > MAX_STATE_BYTES) {
    throw new Error("State file exceeds " + MAX_STATE_BYTES + " bytes.");
  }
  const state = JSON.parse(raw);
  const result = migrate ? migrateState(state, { now }) : state;
  validateState(result);
  return result;
}

export async function saveStateAtomic(filePath, state, { now = Date.now() } = {}) {
  validateState(state);
  const serialized = JSON.stringify(state, null, 2) + "\n";
  if (Buffer.byteLength(serialized, "utf8") > MAX_STATE_BYTES) {
    throw new Error("Serialized state exceeds " + MAX_STATE_BYTES + " bytes.");
  }
  const at = parseTime(now, "now");
  const directory = path.dirname(filePath);
  const temp = path.join(directory, "." + path.basename(filePath) + "." + process.pid + "." + at + "." + randomUUID() + ".tmp");
  let handle;
  try {
    handle = await fs.open(temp, "wx", 0o600);
    await handle.writeFile(serialized, "utf8");
    await handle.sync();
    await handle.close();
    handle = null;
    await fs.rename(temp, filePath);
  } catch (error) {
    if (handle) await handle.close().catch(() => {});
    await fs.unlink(temp).catch(() => {});
    throw error;
  }
  return state;
}
