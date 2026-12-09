export function parseGeminiRetryDelay(details) {
  if (!Array.isArray(details)) return 0;
  const retry = details.find((item) => String(item?.["@type"] || "").includes("RetryInfo"));
  const match = String(retry?.retryDelay || "").match(/^(\d+(?:\.\d+)?)s$/);
  return match ? Number(match[1]) : 0;
}

export function classifyGeminiFailure({ status = 0, code = "", message = "", retryDelaySeconds = 0, now = Date.now(), attemptCount = 1 } = {}) {
  const text = String(message || "").slice(0, 1000);
  const normalized = (String(code) + " " + text).toLowerCase();
  const delay = Number.isFinite(Number(retryDelaySeconds)) && Number(retryDelaySeconds) > 0
    ? Math.min(Number(retryDelaySeconds), 30 * 24 * 3600)
    : 0;
  const result = (kind, waitMs, reason) => ({
    kind,
    retry_after: waitMs === null ? null : new Date(now + waitMs).toISOString(),
    message: reason.slice(0, 1000),
    provider_status: Number(status) || null,
  });
  if (String(code).toUpperCase() === "WORKFLOW_LOGIC_ERROR") {
    return result("workflow_error", null, text || "Agent workflow encountered an internal logic error.");
  }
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
    const backoff = delay ? delay * 1000 : Math.min(6 * 3600_000, 30_000 * (2 ** Math.max(0, Math.min(10, Number(attemptCount) - 1))));
    return result("rate_limit", backoff, text || "Gemini rate limit reached.");
  }
  if (Number(status) === 0 && /fetch failed|network error|network timeout|econnreset|econnrefused|etimedout|socket hang up|connection reset|temporary failure in name resolution/.test(normalized)) {
    const backoff = delay ? delay * 1000 : Math.min(6 * 3600_000, 60_000 * (2 ** Math.max(0, Math.min(8, Number(attemptCount) - 1))));
    return result("transient_error", backoff, text || "Temporary network failure while contacting Gemini.");
  }
  if (Number(status) >= 500 || Number(status) === 408) {
    const backoff = delay ? delay * 1000 : Math.min(6 * 3600_000, 60_000 * (2 ** Math.max(0, Math.min(8, Number(attemptCount) - 1))));
    return result("transient_error", backoff, text || "Temporary Gemini service error.");
  }
  return result("provider_error", null, text || "Gemini rejected the request.");
}
