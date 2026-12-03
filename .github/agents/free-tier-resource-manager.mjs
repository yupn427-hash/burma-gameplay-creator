import { classifyGeminiFailure } from "./quota-policy.mjs";

export const LEDGER_SCHEMA_VERSION = 1;
export const FREE_TIER_POLICY = "free-tier-only";
export const DEFAULT_PROVIDER = "gemini";
export const MAX_EVENTS = 100;
export const MAX_ERROR_CHARS = 1000;

const PROVIDER_ID = /^[a-z][a-z0-9._-]{0,63}$/;
const LIMIT_FIELDS = ["daily_calls", "monthly_calls", "daily_tokens", "monthly_tokens"];
const FAILURE_KINDS = new Set(["daily_quota", "monthly_quota", "rate_limit", "transient_error", "provider_error"]);
const RETRYABLE_FAILURE_KINDS = new Set(["daily_quota", "monthly_quota", "rate_limit", "transient_error", "legacy_quota_wait"]);
const VALID_FAILURE_KINDS = new Set([...FAILURE_KINDS, "legacy_quota_wait"]);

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

function addSafeIntegers(left, right, label) {
  const result = left + right;
  if (!Number.isSafeInteger(result)) throw new Error(label + " exceeds the safe integer range.");
  return result;
}

function requireString(value, label) {
  if (typeof value !== "string" || !value.trim()) throw new Error(label + " must be a non-empty string.");
  return value;
}

function requireProviderId(value, label = "provider") {
  const id = requireString(value, label);
  if (!PROVIDER_ID.test(id)) throw new Error(label + " must be a lowercase provider identifier.");
  return id;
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

function validateLimits(limits, label = "limits") {
  if (limits === null || limits === undefined) return null;
  if (!isObject(limits)) throw new Error(label + " must be an object or null.");
  for (const field of LIMIT_FIELDS) {
    if (!(field in limits)) throw new Error(label + "." + field + " is required.");
    requireNonNegativeInteger(limits[field], label + "." + field);
  }
  return { ...limits };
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
  requireProviderId(key, "provider key");
  requireProviderId(provider.provider, "Provider " + key + ".provider");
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
  requireProviderId(event.provider, "Event " + index + ".provider");
  parseTime(event.at, "Event " + index + ".at");
  if (event.model !== undefined && typeof event.model !== "string") throw new Error("Event " + index + ".model must be a string.");
  for (const field of ["calls", "input_tokens", "output_tokens"]) {
    if (event[field] !== undefined) requireNonNegativeInteger(event[field], "Event " + index + "." + field);
  }
  if (event.type === "usage") requirePositiveInteger(event.calls, "Event " + index + ".calls");
  if (event.type === "failure") {
    requireString(event.failure_kind, "Event " + index + ".failure_kind");
    if (!VALID_FAILURE_KINDS.has(event.failure_kind)) throw new Error("Event " + index + ".failure_kind is not recognized.");
  }
  return true;
}

export function assertFreeTierOnly(ledger) {
  if (!isObject(ledger) || ledger.policy !== FREE_TIER_POLICY) {
    throw new Error("Resource ledger policy must be free-tier-only.");
  }
  for (const [key, provider] of Object.entries(ledger.providers || {})) {
    if (!isObject(provider) || provider.tier !== "free" || provider.paid === true) {
      throw new Error("Provider " + key + " must remain on the free tier.");
    }
  }
  return true;
}

export function assertNoPaidFallback(ledger) {
  return assertFreeTierOnly(ledger);
}

export function validateLedger(ledger) {
  if (!isObject(ledger)) throw new Error("Invalid resource ledger: ledger must be an object.");
  if (ledger.schema_version !== LEDGER_SCHEMA_VERSION) throw new Error("Invalid resource ledger: unsupported schema_version.");
  if (ledger.policy !== FREE_TIER_POLICY) throw new Error("Invalid resource ledger: policy must be free-tier-only.");
  parseTime(ledger.updated_at, "ledger.updated_at");
  if (!isObject(ledger.providers)) throw new Error("Invalid resource ledger: providers must be an object.");
  if (!Array.isArray(ledger.events)) throw new Error("Invalid resource ledger: events must be an array.");
  if (ledger.events.length > MAX_EVENTS) throw new Error("Invalid resource ledger: too many events.");
  for (const [key, provider] of Object.entries(ledger.providers)) validateProvider(provider, key);
  const eventKeys = new Set();
  ledger.events.forEach((event, index) => {
    validateEvent(event, index);
    if (eventKeys.has(event.idempotency_key)) throw new Error("Invalid resource ledger: duplicate event idempotency key.");
    eventKeys.add(event.idempotency_key);
  });
  assertFreeTierOnly(ledger);
  return true;
}

export function createLedger({ now = Date.now(), policy = FREE_TIER_POLICY } = {}) {
  if (policy !== FREE_TIER_POLICY) throw new Error("Resource ledger policy must be free-tier-only.");
  const at = parseTime(now, "now");
  return { schema_version: LEDGER_SCHEMA_VERSION, policy, updated_at: iso(at), providers: {}, events: [] };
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

export function createProvider({ provider = DEFAULT_PROVIDER, model = "unknown", limits = null, now = Date.now(), retry_after = null, last_error = null, last_failure_kind = null } = {}) {
  requireProviderId(provider);
  requireString(model, "model");
  const at = parseTime(now, "now");
  return {
    provider,
    model,
    tier: "free",
    limits: validateLimits(limits, "limits"),
    usage: {
      daily: { calls: 0, tokens: 0, window_start: iso(at), resets_at: iso(nextDailyReset(at)) },
      monthly: { calls: 0, tokens: 0, window_start: iso(at), resets_at: iso(nextMonthlyReset(at)) },
    },
    retry_after: retry_after === null || retry_after === undefined ? null : iso(parseTime(retry_after, "retry_after")),
    last_error: last_error === null || last_error === undefined ? null : redactResourceMessage(last_error),
    last_failure_kind: last_failure_kind === null || last_failure_kind === undefined ? null : requireString(last_failure_kind, "last_failure_kind"),
    updated_at: iso(at),
  };
}

export function ensureProvider(ledger, provider, { model = "unknown", limits = null, now = Date.now() } = {}) {
  validateLedger(ledger);
  requireProviderId(provider);
  const at = parseTime(now, "now");
  const next = structuredClone(ledger);
  if (!Object.hasOwn(next.providers, provider)) {
    next.providers[provider] = createProvider({ provider, model, limits, now: at });
    next.updated_at = iso(at);
  }
  return next;
}

function rollProviderWindows(provider, at) {
  const next = structuredClone(provider);
  let changed = false;
  if (at >= Date.parse(next.usage.daily.resets_at)) {
    next.usage.daily = { calls: 0, tokens: 0, window_start: iso(at), resets_at: iso(nextDailyReset(at)) };
    changed = true;
  }
  if (at >= Date.parse(next.usage.monthly.resets_at)) {
    next.usage.monthly = { calls: 0, tokens: 0, window_start: iso(at), resets_at: iso(nextMonthlyReset(at)) };
    changed = true;
  }
  if (changed) next.updated_at = iso(at);
  return next;
}

function appendEvent(ledger, event) {
  ledger.events.push(event);
  if (ledger.events.length > MAX_EVENTS) ledger.events = ledger.events.slice(-MAX_EVENTS);
}

export function recordUsage(ledger, { provider = DEFAULT_PROVIDER, model = null, calls = 1, inputTokens = 0, outputTokens = 0, at = Date.now(), idempotencyKey = null } = {}) {
  validateLedger(ledger);
  const atMs = parseTime(at, "at");
  const callCount = requirePositiveInteger(calls, "calls");
  const input = requireNonNegativeInteger(inputTokens, "inputTokens");
  const output = requireNonNegativeInteger(outputTokens, "outputTokens");
  const next = structuredClone(ledger);
  requireProviderId(provider);
  const entry = Object.hasOwn(next.providers, provider) ? next.providers[provider] : null;
  if (!entry) throw new Error("Provider not configured: " + provider + ".");
  if (idempotencyKey === null || idempotencyKey === undefined) throw new Error("An explicit idempotencyKey is required.");
  const key = requireString(idempotencyKey, "idempotencyKey");
  if (model !== null && model !== undefined && entry.model !== "unknown" && entry.model !== model) {
    throw new Error("Model mismatch for provider " + provider + ".");
  }
  const effectiveModel = model === null || model === undefined ? entry.model : requireString(model, "model");
  const existingEvent = next.events.find((event) => event.idempotency_key === key);
  if (existingEvent) {
    if (existingEvent.type === "usage" && existingEvent.provider === provider &&
        existingEvent.model === effectiveModel && existingEvent.calls === callCount &&
        existingEvent.input_tokens === input && existingEvent.output_tokens === output) return next;
    throw new Error("Idempotency key was already used for a different resource event.");
  }
  if (model !== null && model !== undefined) entry.model = effectiveModel;
  const rolled = rollProviderWindows(entry, atMs);
  const tokens = addSafeIntegers(input, output, "Combined token usage");
  rolled.usage.daily.calls = addSafeIntegers(rolled.usage.daily.calls, callCount, "Daily call usage");
  rolled.usage.daily.tokens = addSafeIntegers(rolled.usage.daily.tokens, tokens, "Daily token usage");
  rolled.usage.monthly.calls = addSafeIntegers(rolled.usage.monthly.calls, callCount, "Monthly call usage");
  rolled.usage.monthly.tokens = addSafeIntegers(rolled.usage.monthly.tokens, tokens, "Monthly token usage");
  if (rolled.last_failure_kind === "provider_error") {
    rolled.last_failure_kind = null;
    rolled.last_error = null;
  }
  if (rolled.retry_after && Date.parse(rolled.retry_after) <= atMs) {
    rolled.retry_after = null;
    rolled.last_failure_kind = null;
  }
  rolled.updated_at = iso(atMs);
  next.providers[provider] = rolled;
  next.updated_at = iso(atMs);
  appendEvent(next, {
    idempotency_key: key,
    type: "usage",
    provider,
    model: rolled.model,
    calls: callCount,
    input_tokens: input,
    output_tokens: output,
    at: iso(atMs),
    failure_kind: null,
  });
  return next;
}

export function classifyFailure({ provider = DEFAULT_PROVIDER, status = 0, code = "", message = "", retryDelaySeconds = 0, now = Date.now(), attemptCount = 1 } = {}) {
  const at = parseTime(now, "now");
  requireProviderId(provider);
  const attempts = requirePositiveInteger(attemptCount, "attemptCount");
  const retryDelay = Number(retryDelaySeconds);
  if (!Number.isFinite(retryDelay) || retryDelay < 0) throw new Error("retryDelaySeconds must be a non-negative finite number.");
  if (provider === "gemini") {
    const result = classifyGeminiFailure({ status, code, message, retryDelaySeconds: retryDelay, now: at, attemptCount: attempts });
    return { ...result, message: redactResourceMessage(result.message) };
  }
  const text = redactResourceMessage(message);
  const normalized = (String(code) + " " + text).toLowerCase();
  const delay = retryDelay > 0 ? Math.min(retryDelay, 30 * 24 * 3600) : 0;
  const result = (kind, waitMs, reason) => ({
    kind,
    retry_after: waitMs === null ? null : iso(at + waitMs),
    message: redactResourceMessage(reason || text || kind),
    provider_status: Number(status) || null,
  });
  if (/monthly|per month|monthly limit|month quota/.test(normalized)) return result("monthly_quota", delay ? delay * 1000 : 30 * 24 * 3600_000, text);
  if (/daily|per day|daily limit|day quota/.test(normalized)) return result("daily_quota", delay ? delay * 1000 : 24 * 3600_000, text);
  if (Number(status) === 429 || /resource_exhausted|rate.?limit|too many requests|quota exceeded/.test(normalized)) {
    return result("rate_limit", delay ? delay * 1000 : Math.min(6 * 3600_000, 30_000 * (2 ** Math.max(0, Math.min(10, attempts - 1)))), text);
  }
  if (Number(status) === 0 && /fetch failed|network error|network timeout|econnreset|econnrefused|etimedout|socket hang up|connection reset|temporary failure in name resolution/.test(normalized)) {
    return result("transient_error", delay ? delay * 1000 : Math.min(6 * 3600_000, 60_000 * (2 ** Math.max(0, Math.min(8, attempts - 1)))), text);
  }
  if (Number(status) >= 500 || Number(status) === 408) {
    return result("transient_error", delay ? delay * 1000 : Math.min(6 * 3600_000, 60_000 * (2 ** Math.max(0, Math.min(8, Number(attemptCount) - 1)))), text);
  }
  return result("provider_error", null, text);
}

export function applyFailure(ledger, { provider = DEFAULT_PROVIDER, failure, at = Date.now(), idempotencyKey = null } = {}) {
  validateLedger(ledger);
  if (!isObject(failure)) throw new Error("failure must be an object.");
  const atMs = parseTime(at, "at");
  const next = structuredClone(ledger);
  requireProviderId(provider);
  const entry = Object.hasOwn(next.providers, provider) ? next.providers[provider] : null;
  if (!entry) throw new Error("Provider not configured: " + provider + ".");
  const kind = FAILURE_KINDS.has(failure.kind) ? failure.kind : "provider_error";
  if (idempotencyKey === null || idempotencyKey === undefined) throw new Error("An explicit idempotencyKey is required.");
  const key = requireString(idempotencyKey, "idempotencyKey");
  const existingEvent = next.events.find((event) => event.idempotency_key === key);
  if (existingEvent) {
    if (existingEvent.type === "failure" && existingEvent.provider === provider && existingEvent.failure_kind === kind) return next;
    throw new Error("Idempotency key was already used for a different resource event.");
  }
  let retryAt = failure.retry_after === null || failure.retry_after === undefined ? null : parseTime(failure.retry_after, "failure.retry_after");
  if (retryAt !== null && retryAt < atMs) retryAt = atMs;
  if (retryAt === null) {
    if (kind === "daily_quota") retryAt = nextDailyReset(atMs);
    else if (kind === "monthly_quota") retryAt = nextMonthlyReset(atMs);
    else if (kind === "rate_limit") retryAt = atMs + 30 * 60_000;
    else if (kind === "transient_error") retryAt = atMs + 60 * 60_000;
  }
  const rolled = rollProviderWindows(entry, atMs);
  const existing = rolled.retry_after ? Date.parse(rolled.retry_after) : 0;
  const finalRetry = retryAt === null ? (existing || null) : Math.max(existing, retryAt);
  rolled.retry_after = finalRetry === null ? null : iso(finalRetry);
  rolled.last_error = redactResourceMessage(failure.message || kind);
  rolled.last_failure_kind = kind;
  rolled.updated_at = iso(atMs);
  next.providers[provider] = rolled;
  next.updated_at = iso(atMs);
  appendEvent(next, {
    idempotency_key: key,
    type: "failure",
    provider,
    model: rolled.model,
    calls: 0,
    input_tokens: 0,
    output_tokens: 0,
    at: iso(atMs),
    failure_kind: kind,
  });
  return next;
}

export function canRun(ledger, { provider = DEFAULT_PROVIDER, calls = 1, tokens = 0, at = Date.now() } = {}) {
  validateLedger(ledger);
  const atMs = parseTime(at, "at");
  const callCount = requirePositiveInteger(calls, "calls");
  const tokenCount = requireNonNegativeInteger(tokens, "tokens");
  requireProviderId(provider);
  const entry = Object.hasOwn(ledger.providers, provider) ? ledger.providers[provider] : null;
  if (!entry) return { allowed: false, reason: "provider-not-configured", next_eligible_at: null, remaining: null };
  const rolled = rollProviderWindows(entry, atMs);
  const failureKind = rolled.last_failure_kind;
  if (failureKind && !VALID_FAILURE_KINDS.has(failureKind)) {
    return { allowed: false, reason: "provider-error-requires-review", next_eligible_at: null, remaining: null };
  }
  if (failureKind === "provider_error") {
    return { allowed: false, reason: "provider-error-requires-review", next_eligible_at: null, remaining: null };
  }
  if (failureKind && !RETRYABLE_FAILURE_KINDS.has(failureKind)) {
    return { allowed: false, reason: "provider-error-requires-review", next_eligible_at: null, remaining: null };
  }
  if (failureKind && !rolled.retry_after) {
    return { allowed: false, reason: "provider-error-requires-review", next_eligible_at: null, remaining: null };
  }
  if (rolled.retry_after && Date.parse(rolled.retry_after) > atMs) {
    return { allowed: false, reason: "quota-wait", next_eligible_at: rolled.retry_after, remaining: null };
  }
  if (!rolled.limits) return { allowed: false, reason: "provider-limits-missing", next_eligible_at: null, remaining: null };
  const limits = rolled.limits;
  const remaining = {
    daily_calls: Math.max(0, limits.daily_calls - rolled.usage.daily.calls),
    monthly_calls: Math.max(0, limits.monthly_calls - rolled.usage.monthly.calls),
    daily_tokens: Math.max(0, limits.daily_tokens - rolled.usage.daily.tokens),
    monthly_tokens: Math.max(0, limits.monthly_tokens - rolled.usage.monthly.tokens),
  };
  if (callCount > limits.monthly_calls - rolled.usage.monthly.calls || tokenCount > limits.monthly_tokens - rolled.usage.monthly.tokens) {
    return { allowed: false, reason: "monthly-limit", next_eligible_at: rolled.usage.monthly.resets_at, remaining };
  }
  if (callCount > limits.daily_calls - rolled.usage.daily.calls || tokenCount > limits.daily_tokens - rolled.usage.daily.tokens) {
    return { allowed: false, reason: "daily-limit", next_eligible_at: rolled.usage.daily.resets_at, remaining };
  }
  return { allowed: true, reason: null, next_eligible_at: null, remaining };
}

export function nextEligibleAt(ledger, { provider = DEFAULT_PROVIDER, at = Date.now() } = {}) {
  const result = canRun(ledger, { provider, at });
  return result.allowed ? null : result.next_eligible_at;
}

export function summarize(ledger, { at = Date.now() } = {}) {
  validateLedger(ledger);
  const atMs = parseTime(at, "at");
  const providers = Object.entries(ledger.providers).map(([key, entry]) => {
    const rolled = rollProviderWindows(entry, atMs);
    const eligibility = canRun(ledger, { provider: key, at: atMs });
    return {
      provider: key,
      model: rolled.model,
      tier: rolled.tier,
      limits: rolled.limits,
      usage: rolled.usage,
      retry_after: rolled.retry_after,
      last_error: rolled.last_error,
      last_failure_kind: rolled.last_failure_kind,
      allowed: eligibility.allowed,
      reason: eligibility.reason,
      next_eligible_at: eligibility.next_eligible_at,
      remaining: eligibility.remaining,
    };
  });
  return {
    schema_version: ledger.schema_version,
    policy: ledger.policy,
    updated_at: ledger.updated_at,
    evaluated_at: iso(atMs),
    providers,
    event_count: ledger.events.length,
  };
}
