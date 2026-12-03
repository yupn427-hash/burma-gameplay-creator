/**
 * Pure in-memory Gemini Free Tier quota accounting.
 *
 * This module deliberately does not persist state or perform network requests.
 * Callers must persist the ledger through a shared, serialized store before
 * relying on it as a cross-workflow quota guard.
 */
import {
  nextDailyReset,
  nextMonthlyReset,
} from "./resource-ledger-state.mjs";

const DEFAULT_LIMITS = Object.freeze({
  requestsPerMinute: 15,
  tokensPerMinute: 250_000,
  requestsPerDay: 450,
});

function timestamp(value) {
  const result = value instanceof Date ? value.getTime() : Number(value);
  if (!Number.isFinite(result)) throw new Error("now must be a valid timestamp.");
  return result;
}

function integer(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(label + " must be a non-negative safe integer.");
  }
  return value;
}

function ensureGemini(resources, model, at) {
  if (!resources || resources.policy !== "free-tier-only" || !resources.providers) {
    throw new Error("A free-tier resource ledger is required.");
  }
  let provider = resources.providers.gemini;
  if (!provider) {
    provider = {
      provider: "gemini",
      model,
      tier: "free",
      limits: null,
      usage: {
        daily: { calls: 0, tokens: 0, window_start: new Date(at).toISOString(), resets_at: new Date(nextDailyReset(at)).toISOString() },
        monthly: { calls: 0, tokens: 0, window_start: new Date(at).toISOString(), resets_at: new Date(nextMonthlyReset(at)).toISOString() },
      },
      retry_after: null,
      last_error: null,
      last_failure_kind: null,
      updated_at: new Date(at).toISOString(),
    };
    resources.providers.gemini = provider;
  }
  if (provider.tier !== "free" || provider.paid === true) {
    throw new Error("Gemini paid fallback is forbidden by free-tier-only policy.");
  }
  if (provider.model !== model && provider.model !== "unknown") {
    throw new Error("Gemini model does not match the ledger provider model.");
  }
  provider.model = model;
  for (const windowName of ["daily", "monthly"]) {
    const window = provider.usage[windowName];
    if (at >= Date.parse(window.resets_at)) {
      window.calls = 0;
      window.tokens = 0;
      window.window_start = new Date(at).toISOString();
      window.resets_at = new Date(windowName === "daily" ? nextDailyReset(at) : nextMonthlyReset(at)).toISOString();
    }
  }
  return provider;
}

function normalizeLimits(limits) {
  const merged = { ...DEFAULT_LIMITS, ...limits };
  for (const key of Object.keys(DEFAULT_LIMITS)) integer(merged[key], "limits." + key);
  return merged;
}

/**
 * Checks conservative request estimates before sending a Gemini request.
 * Does not reserve quota: a shared atomic store is required to make concurrent
 * callers safe. The rolling-minute window uses successful usage events.
 */
export function assertGeminiQuotaAvailable(resources, {
  model = "gemini-3.5-flash-lite",
  estimatedInputTokens,
  maxOutputTokens,
  now = Date.now(),
  limits,
} = {}) {
  const at = timestamp(now);
  const input = integer(estimatedInputTokens, "estimatedInputTokens");
  const output = integer(maxOutputTokens, "maxOutputTokens");
  if (output < 1) throw new Error("maxOutputTokens must be positive.");
  const policy = normalizeLimits(limits);
  const provider = ensureGemini(resources, model, at);
  const daily = provider.usage.daily;
  if (daily.calls + 1 > policy.requestsPerDay) {
    throw new Error("Gemini daily request budget exhausted; no provider call was made.");
  }
  const recent = resources.events.filter((event) =>
    event.provider === "gemini" &&
    event.type === "usage" &&
    at - Date.parse(event.at) < 60_000 &&
    at >= Date.parse(event.at)
  );
  const recentCalls = recent.reduce((sum, event) => sum + event.calls, 0);
  const recentTokens = recent.reduce((sum, event) => sum + (event.input_tokens || 0) + (event.output_tokens || 0), 0);
  if (recentCalls + 1 > policy.requestsPerMinute) {
    throw new Error("Gemini requests-per-minute budget exhausted; no provider call was made.");
  }
  if (recentTokens + input + output > policy.tokensPerMinute) {
    throw new Error("Gemini tokens-per-minute budget exhausted; no provider call was made.");
  }
  return {
    allowed: true,
    estimated_total_tokens: input + output,
    remaining_daily_requests: policy.requestsPerDay - daily.calls - 1,
    remaining_requests_this_minute: policy.requestsPerMinute - recentCalls - 1,
    remaining_tokens_this_minute: policy.tokensPerMinute - recentTokens - input - output,
  };
}

/** Records actual usageMetadata once per idempotency key. */
export function recordGeminiUsage(resources, {
  idempotencyKey,
  model = "gemini-3.5-flash-lite",
  inputTokens,
  outputTokens,
  now = Date.now(),
} = {}) {
  if (typeof idempotencyKey !== "string" || !idempotencyKey.trim()) {
    throw new Error("idempotencyKey must be a non-empty string.");
  }
  const input = integer(inputTokens, "inputTokens");
  const output = integer(outputTokens, "outputTokens");
  const at = timestamp(now);
  const provider = ensureGemini(resources, model, at);
  if (!Array.isArray(resources.events)) throw new Error("Resource ledger events must be an array.");
  if (resources.events.some((event) => event.idempotency_key === idempotencyKey)) {
    return { recorded: false, duplicate: true };
  }
  const total = input + output;
  if (!Number.isSafeInteger(total)) throw new Error("Total token usage exceeds the safe integer range.");
  provider.usage.daily.calls += 1;
  provider.usage.daily.tokens += total;
  provider.usage.monthly.calls += 1;
  provider.usage.monthly.tokens += total;
  provider.updated_at = new Date(at).toISOString();
  resources.updated_at = provider.updated_at;
  resources.events.push({
    idempotency_key: idempotencyKey,
    type: "usage",
    provider: "gemini",
    model,
    calls: 1,
    input_tokens: input,
    output_tokens: output,
    at: provider.updated_at,
  });
  if (resources.events.length > 100) resources.events.splice(0, resources.events.length - 100);
  return { recorded: true, duplicate: false, total_tokens: total };
}
