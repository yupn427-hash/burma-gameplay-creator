const PROVIDER_ID = /^[a-z][a-z0-9._-]{0,63}$/;
const STATUSES = new Set(["unknown", "available", "rate_limited", "daily_quota", "monthly_quota", "blocked"]);
const FAILURE_KINDS = new Set(["daily_quota", "monthly_quota", "rate_limit", "transient_error", "provider_error", "legacy_quota_wait"]);
const COUNTERS = ["calls", "input_tokens", "output_tokens"];
const MAX_RECENT_CALL_IDS = 256;

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function timestamp(value, label) {
  const parsed = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(parsed)) throw new Error(label + " must be a valid timestamp.");
  return parsed;
}

function iso(value) {
  return new Date(timestamp(value, "timestamp")).toISOString();
}

function periodKeys(at) {
  const date = new Date(timestamp(at, "timestamp"));
  return {
    daily: date.toISOString().slice(0, 10),
    monthly: date.toISOString().slice(0, 7),
  };
}

function emptyCounter(period) {
  return { period, calls: 0, input_tokens: 0, output_tokens: 0 };
}

function defaultProvider(at) {
  const keys = periodKeys(at);
  return {
    status: "unknown",
    model: null,
    usage: { daily: emptyCounter(keys.daily), monthly: emptyCounter(keys.monthly) },
    limits: { daily: null, monthly: null },
    retry_after: null,
    last_failure: null,
    updated_at: iso(at),
  };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function validateCounter(counter, label, expectedPeriod) {
  if (!isObject(counter) || counter.period !== expectedPeriod) throw new Error(label + " has an invalid period.");
  for (const key of COUNTERS) {
    if (!Number.isSafeInteger(counter[key]) || counter[key] < 0) throw new Error(label + "." + key + " must be a non-negative safe integer.");
  }
}

function validateLimit(limit, label) {
  if (limit === null) return;
  if (!isObject(limit)) throw new Error(label + " must be an object or null.");
  for (const key of COUNTERS) {
    if (limit[key] !== undefined && limit[key] !== null && (!Number.isSafeInteger(limit[key]) || limit[key] < 0)) {
      throw new Error(label + "." + key + " must be a non-negative safe integer or null.");
    }
  }
}

export function redactResourceText(value) {
  return String(value ?? "")
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi, "Bearer [REDACTED]")
    .replace(/\b(?:ghp|gho|ghu|ghs|github_pat|sk)-[A-Za-z0-9_]{12,}\b/gi, "[REDACTED]")
    .replace(/\b(api[_-]?key|access[_-]?token|secret)\s*[:=]\s*[^,\s]+/gi, "$1=[REDACTED]")
    .slice(0, 300);
}

export function createResourceLedger({ now = Date.now() } = {}) {
  const at = iso(now);
  return {
    schema_version: 1,
    policy: "free-tier-only",
    updated_at: at,
    providers: {},
    recent_call_ids: [],
  };
}

export function validateResourceLedger(ledger) {
  if (!isObject(ledger) || ledger.schema_version !== 1 || ledger.policy !== "free-tier-only") {
    throw new Error("Unsupported or invalid resource ledger schema.");
  }
  timestamp(ledger.updated_at, "ledger.updated_at");
  if (!isObject(ledger.providers)) throw new Error("ledger.providers must be an object.");
  if (!Array.isArray(ledger.recent_call_ids) || ledger.recent_call_ids.length > MAX_RECENT_CALL_IDS) {
    throw new Error("ledger.recent_call_ids must be an array of at most " + MAX_RECENT_CALL_IDS + " entries.");
  }
  if (ledger.recent_call_ids.some((id) => typeof id !== "string" || !id || id.length > 200)) {
    throw new Error("ledger.recent_call_ids contains an invalid call ID.");
  }
  if (new Set(ledger.recent_call_ids).size !== ledger.recent_call_ids.length) {
    throw new Error("ledger.recent_call_ids must not contain duplicates.");
  }
  for (const [provider, record] of Object.entries(ledger.providers)) {
    if (!PROVIDER_ID.test(provider) || !isObject(record)) throw new Error("Invalid provider entry: " + provider);
    if (!STATUSES.has(record.status)) throw new Error("Invalid provider status for " + provider);
    if (record.model !== null && typeof record.model !== "string") throw new Error("Invalid provider model for " + provider);
    if (!isObject(record.usage) || !isObject(record.limits)) throw new Error("Invalid provider usage or limits for " + provider);
    const day = record.usage.daily?.period;
    const month = record.usage.monthly?.period;
    if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("Invalid daily usage period for " + provider);
    if (typeof month !== "string" || !/^\d{4}-\d{2}$/.test(month)) throw new Error("Invalid monthly usage period for " + provider);
    validateCounter(record.usage.daily, provider + ".usage.daily", day);
    validateCounter(record.usage.monthly, provider + ".usage.monthly", month);
    validateLimit(record.limits.daily, provider + ".limits.daily");
    validateLimit(record.limits.monthly, provider + ".limits.monthly");
    if (record.retry_after !== null) timestamp(record.retry_after, provider + ".retry_after");
    if (["rate_limited", "daily_quota", "monthly_quota"].includes(record.status) && record.retry_after === null) throw new Error("A retry timestamp is required for " + record.status + " provider " + provider);
    if (record.last_failure !== null && !isObject(record.last_failure)) throw new Error("Invalid last_failure for " + provider);
    timestamp(record.updated_at, provider + ".updated_at");
  }
  return true;
}

function prepareLedger(ledger, at) {
  const value = ledger === undefined || ledger === null ? createResourceLedger({ now: at }) : clone(ledger);
  validateResourceLedger(value);
  return value;
}

function ensureProvider(ledger, provider, at) {
  if (typeof provider !== "string" || !PROVIDER_ID.test(provider)) throw new Error("provider must be a lowercase provider slug.");
  if (!ledger.providers[provider]) ledger.providers[provider] = defaultProvider(at);
  return ledger.providers[provider];
}

function normalizeLimits(limits, label) {
  if (limits === null || limits === undefined) return null;
  if (!isObject(limits)) throw new Error(label + " must be an object or null.");
  const result = {};
  for (const key of COUNTERS) {
    const value = limits[key];
    if (value !== undefined && value !== null) {
      if (!Number.isSafeInteger(value) || value < 0) throw new Error(label + "." + key + " must be a non-negative safe integer.");
      result[key] = value;
    }
  }
  return result;
}

export function configureProviderLimits(ledger, { provider, daily = null, monthly = null, at = Date.now() } = {}) {
  const next = prepareLedger(ledger, at);
  const record = ensureProvider(next, provider, at);
  record.limits = {
    daily: normalizeLimits(daily, "daily limits"),
    monthly: normalizeLimits(monthly, "monthly limits"),
  };
  record.updated_at = iso(at);
  next.updated_at = iso(at);
  validateResourceLedger(next);
  return next;
}

function rollCounter(counter, period) {
  return counter.period === period ? counter : emptyCounter(period);
}

export function recordUsage(ledger, { provider, model = null, call_id, input_tokens = 0, output_tokens = 0, at = Date.now() } = {}) {
  if (typeof call_id !== "string" || !call_id.trim() || call_id.length > 200) throw new Error("A non-empty call_id of at most 200 characters is required.");
  for (const [name, value] of [["input_tokens", input_tokens], ["output_tokens", output_tokens]]) {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error(name + " must be a non-negative safe integer.");
  }
  if (model !== null && typeof model !== "string") throw new Error("model must be a string or null.");
  const next = prepareLedger(ledger, at);
  if (next.recent_call_ids.includes(call_id)) return { ledger: next, duplicate: true };
  const record = ensureProvider(next, provider, at);
  const keys = periodKeys(at);
  record.usage.daily = rollCounter(record.usage.daily, keys.daily);
  record.usage.monthly = rollCounter(record.usage.monthly, keys.monthly);
  for (const counter of [record.usage.daily, record.usage.monthly]) {
    counter.calls += 1;
    counter.input_tokens += input_tokens;
    counter.output_tokens += output_tokens;
    for (const key of COUNTERS) if (!Number.isSafeInteger(counter[key])) throw new Error("Usage counter exceeded the safe integer range.");
  }
  record.model = model;
  if (!record.retry_after || Date.parse(record.retry_after) <= timestamp(at, "at")) {
    record.status = "available";
    record.retry_after = null;
    record.last_failure = null;
  }
  record.updated_at = iso(at);
  next.recent_call_ids = [...next.recent_call_ids, call_id].slice(-MAX_RECENT_CALL_IDS);
  next.updated_at = iso(at);
  validateResourceLedger(next);
  return { ledger: next, duplicate: false };
}

export function applyFailure(ledger, { provider, kind, retry_after = null, provider_status = null, message = "", at = Date.now() } = {}) {
  if (!FAILURE_KINDS.has(kind)) throw new Error("Unsupported normalized failure kind.");
  if (retry_after !== null) timestamp(retry_after, "retry_after");
  if (["daily_quota", "monthly_quota", "rate_limit", "transient_error", "legacy_quota_wait"].includes(kind) && retry_after === null) {
    throw new Error(kind + " requires a retry_after timestamp.");
  }
  if (provider_status !== null && (!Number.isInteger(provider_status) || provider_status < 0)) throw new Error("provider_status must be a non-negative integer or null.");
  const next = prepareLedger(ledger, at);
  const record = ensureProvider(next, provider, at);
  const status = kind === "daily_quota" ? "daily_quota"
    : kind === "monthly_quota" ? "monthly_quota"
    : kind === "rate_limit" || kind === "transient_error" || kind === "legacy_quota_wait" ? "rate_limited"
    : "blocked";
  record.status = status;
  record.retry_after = retry_after === null ? null : iso(retry_after);
  record.last_failure = {
    kind,
    recorded_at: iso(at),
    retry_after: record.retry_after,
    provider_status,
  };
  record.updated_at = iso(at);
  next.updated_at = iso(at);
  validateResourceLedger(next);
  return next;
}

function periodResetAt(period, now) {
  const date = new Date(timestamp(now, "now"));
  if (period === "daily") return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1)).toISOString();
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1)).toISOString();
}

function limitReached(usage, limit) {
  if (!limit) return false;
  return COUNTERS.some((key) => limit[key] !== undefined && limit[key] !== null && usage[key] >= limit[key]);
}

export function canRun(ledger, provider, { now = Date.now() } = {}) {
  validateResourceLedger(ledger);
  if (typeof provider !== "string" || !PROVIDER_ID.test(provider)) throw new Error("provider must be a lowercase provider slug.");
  const record = ledger.providers[provider];
  if (!record) return { eligible: true, provider, quota_known: false, reason: "no_observed_provider_record", retry_after: null };
  if (record.status === "blocked") return { eligible: false, provider, quota_known: true, reason: "provider_blocked", retry_after: null };
  if (record.retry_after && Date.parse(record.retry_after) > timestamp(now, "now")) {
    return { eligible: false, provider, quota_known: true, reason: "provider_wait", retry_after: record.retry_after };
  }
  const keys = periodKeys(now);
  const daily = record.usage.daily.period === keys.daily ? record.usage.daily : emptyCounter(keys.daily);
  const monthly = record.usage.monthly.period === keys.monthly ? record.usage.monthly : emptyCounter(keys.monthly);
  if (limitReached(daily, record.limits.daily)) {
    return { eligible: false, provider, quota_known: true, reason: "daily_limit_reached", retry_after: periodResetAt("daily", now) };
  }
  if (limitReached(monthly, record.limits.monthly)) {
    return { eligible: false, provider, quota_known: true, reason: "monthly_limit_reached", retry_after: periodResetAt("monthly", now) };
  }
  const quotaKnown = Boolean(record.limits.daily || record.limits.monthly);
  return { eligible: true, provider, quota_known: quotaKnown, reason: quotaKnown ? "within_configured_limits" : "usage_observed_limits_unknown", retry_after: null };
}

export function nextEligibleAt(ledger, provider, { now = Date.now() } = {}) {
  const decision = canRun(ledger, provider, { now });
  return decision.eligible ? null : decision.retry_after;
}

export function summarize(ledger, { now = Date.now() } = {}) {
  validateResourceLedger(ledger);
  const providers = {};
  for (const [provider, record] of Object.entries(ledger.providers)) {
    const decision = canRun(ledger, provider, { now });
    providers[provider] = {
      status: record.status,
      model: record.model,
      usage: clone(record.usage),
      limits: clone(record.limits),
      quota_known: decision.quota_known,
      eligible: decision.eligible,
      reason: decision.reason,
      retry_after: decision.retry_after,
      last_failure: record.last_failure ? {
        kind: record.last_failure.kind,
        recorded_at: record.last_failure.recorded_at,
        retry_after: record.last_failure.retry_after,
        provider_status: record.last_failure.provider_status,
      } : null,
      updated_at: record.updated_at,
    };
  }
  return { schema_version: ledger.schema_version, policy: ledger.policy, updated_at: ledger.updated_at, providers };
}
