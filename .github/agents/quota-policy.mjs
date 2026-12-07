export function parseGeminiRetryDelay(details) {
  if (!Array.isArray(details)) return 0;
  const retry = details.find((item) => String(item?.["@type"] || "").includes("RetryInfo"));
  const match = String(retry?.retryDelay || "").match(/^(\d+(?:\.\d+)?)s$/);
  return match ? Number(match[1]) : 0;
}

export function calculateExponentialBackoffMs(attemptCount, { baseDelayMs, maxDelayMs, maxExponent = 10 } = {}) {
  if (!Number.isFinite(baseDelayMs) || baseDelayMs <= 0) {
    throw new Error("Backoff baseDelayMs must be a positive finite number.");
  }
  if (!Number.isFinite(maxDelayMs) || maxDelayMs < baseDelayMs) {
    throw new Error("Backoff maxDelayMs must be finite and at least baseDelayMs.");
  }
  if (!Number.isInteger(maxExponent) || maxExponent < 0 || maxExponent > 30) {
    throw new Error("Backoff maxExponent must be an integer from 0 to 30.");
  }
  const attempts = Number.isSafeInteger(attemptCount) && attemptCount > 0 ? attemptCount : 1;
  const exponent = Math.min(maxExponent, attempts - 1);
  return Math.min(maxDelayMs, baseDelayMs * (2 ** exponent));
}

export function parseAgentFailureCheckpoint(encoded) {
  const invalid = (error) => ({ valid: false, error });
  if (typeof encoded !== "string" || encoded.length === 0 || encoded.length % 4 !== 0 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
    return invalid("Failure checkpoint is not canonical base64.");
  }
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length === 0 || bytes.toString("base64") !== encoded) {
    return invalid("Failure checkpoint base64 encoding is invalid.");
  }
  const json = bytes.toString("utf8");
  if (!Buffer.from(json, "utf8").equals(bytes)) {
    return invalid("Failure checkpoint is not valid UTF-8.");
  }
  let value;
  try {
    value = JSON.parse(json);
  } catch {
    return invalid("Failure checkpoint JSON is malformed.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return invalid("Failure checkpoint must contain a JSON object.");
  }
  if (typeof value.kind !== "string" || !value.kind.trim() || value.kind.trim().length > 80) {
    return invalid("Failure checkpoint kind must be a non-empty string of at most 80 characters.");
  }
  if (typeof value.message !== "string" || !value.message.trim()) {
    return invalid("Failure checkpoint message must be a non-empty string.");
  }
  const retryAfter = value.retry_after ?? null;
  if (retryAfter !== null &&
      (typeof retryAfter !== "string" ||
       !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(retryAfter) ||
       !Number.isFinite(Date.parse(retryAfter)))) {
    return invalid("Failure checkpoint retry_after must be null or a UTC ISO timestamp.");
  }
  if (["daily_quota", "monthly_quota"].includes(value.kind.trim()) && retryAfter === null) {
    return invalid("Quota failure checkpoint requires a valid retry_after timestamp.");
  }
  if (value.provider_status !== undefined && value.provider_status !== null &&
      (typeof value.provider_status !== "number" || !Number.isFinite(value.provider_status))) {
    return invalid("Failure checkpoint provider_status must be a finite number or null.");
  }
  return {
    valid: true,
    failure: {
      ...value,
      kind: value.kind.trim(),
      message: value.message.trim().slice(0, 1000),
      retry_after: retryAfter,
    },
  };
}

export function classifyGeminiFailure({ status = 0, code = "", message = "", retryDelaySeconds = 0, now = Date.now(), attemptCount = 1 } = {}) {
  const text = String(message || "").slice(0, 1000);
  const normalized = (String(code) + " " + text).toLowerCase();
  const delaySeconds = Number(retryDelaySeconds);
  const delay = Number.isFinite(delaySeconds) && delaySeconds > 0
    ? Math.min(delaySeconds, 30 * 24 * 3600)
    : 0;
  const timestamp = Number.isFinite(now) ? now : Date.now();
  const result = (kind, waitMs, reason) => ({
    kind,
    retry_after: waitMs === null ? null : new Date(timestamp + waitMs).toISOString(),
    message: reason.slice(0, 1000),
    provider_status: Number(status) || null,
  });
  if (/returned no changes or exceeded the 5-file limit|returned no files or exceeded the 5-file limit|exceeded the 5-file limit|developer output must contain 1-5 files and a notes array|developer output must declare changes or no_changes|developer (?:changes|no_changes) output must contain|developer no_changes output contains invalid or duplicate criterion evidence|developer output contains an invalid file entry/.test(normalized)) {
    const backoff = 15 * 60_000;
    return result("agent_output_error", backoff, text || "Agent output did not match the required structured contract; a bounded retry is scheduled.");
  }
  if (/malformed_response|empty_model_response|invalid_model_response/.test(normalized)) {
    return result("invalid_model_response", null, text || "Gemini returned a response that did not match the required JSON contract.");
  }
  if (/monthly|per month|monthly limit|month quota/.test(normalized)) {
    return result("monthly_quota", delay ? delay * 1000 : 30 * 24 * 3600_000, text || "Gemini monthly quota exhausted.");
  }
  if (/daily|per day|daily limit|day quota/.test(normalized)) {
    return result("daily_quota", delay ? delay * 1000 : 24 * 3600_000, text || "Gemini daily quota exhausted.");
  }
  if (Number(status) === 429 || /resource_exhausted|rate.?limit|too many requests|quota exceeded/.test(normalized)) {
    const backoff = delay ? delay * 1000 : calculateExponentialBackoffMs(attemptCount, { baseDelayMs: 30_000, maxDelayMs: 6 * 3600_000 });
    return result("rate_limit", backoff, text || "Gemini rate limit reached.");
  }
  if (Number(status) === 0 && /fetch failed|network error|network timeout|econnreset|econnrefused|etimedout|socket hang up|connection reset|temporary failure in name resolution/.test(normalized)) {
    const backoff = delay ? delay * 1000 : calculateExponentialBackoffMs(attemptCount, { baseDelayMs: 60_000, maxDelayMs: 6 * 3600_000, maxExponent: 8 });
    return result("transient_error", backoff, text || "Temporary network failure while contacting Gemini.");
  }
  if (Number(status) >= 500 || Number(status) === 408) {
    const backoff = delay ? delay * 1000 : calculateExponentialBackoffMs(attemptCount, { baseDelayMs: 60_000, maxDelayMs: 6 * 3600_000, maxExponent: 8 });
    return result("transient_error", backoff, text || "Temporary Gemini service error.");
  }
  return result("provider_error", null, text || "Gemini rejected the request.");
}
