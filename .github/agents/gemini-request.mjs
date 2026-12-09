import { parseGeminiRetryDelay } from "./quota-policy.mjs";

const RETRYABLE_HTTP_STATUSES = new Set([408, 500, 502, 503, 504]);

export function getGeminiRetryDelaySeconds(response, payload, { now = Date.now() } = {}) {
  const googleDelay = parseGeminiRetryDelay(payload?.error?.details);
  const retryAfter = response?.headers?.get?.("retry-after");
  let headerDelay = 0;
  if (typeof retryAfter === "string" && retryAfter.trim()) {
    const value = retryAfter.trim();
    if (/^\d+(?:\.\d+)?$/.test(value)) {
      headerDelay = Number(value);
    } else {
      const retryAt = Date.parse(value);
      if (Number.isFinite(retryAt)) headerDelay = Math.max(0, (retryAt - now) / 1000);
    }
  }
  return Math.max(0, googleDelay, headerDelay);
}

/**
 * Retry only transient transport/server failures. A single quota reservation
 * must surround this helper so retries cannot create duplicate reservations.
 * 429/quota responses are deliberately returned immediately for normal
 * quota classification and deferred scheduling.
 */
export async function fetchGeminiWithRetry(url, options, {
  fetchImpl = fetch,
  sleepImpl = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  maxAttempts = 3,
  baseDelayMs = 20000,
  maxDelayMs = 60000,
} = {}) {
  if (typeof fetchImpl !== "function" || typeof sleepImpl !== "function") {
    throw new Error("Gemini retry requires fetch and sleep functions.");
  }
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 3) {
    throw new Error("Gemini retry maxAttempts must be between 1 and 3.");
  }
  if (!Number.isFinite(baseDelayMs) || baseDelayMs < 0
      || !Number.isFinite(maxDelayMs) || maxDelayMs < baseDelayMs) {
    throw new Error("Gemini retry delay bounds are invalid.");
  }

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let response;
    try {
      response = await fetchImpl(url, options);
    } catch (error) {
      if (attempt === maxAttempts) throw error;
      await sleepImpl(Math.min(maxDelayMs, baseDelayMs * (2 ** (attempt - 1))));
      continue;
    }

    if (!RETRYABLE_HTTP_STATUSES.has(Number(response?.status)) || attempt === maxAttempts) {
      return response;
    }

    let errorPayload = null;
    try {
      errorPayload = await response.clone().json();
    } catch {
      // A malformed error body must not prevent bounded exponential backoff.
    }
    const providerDelayMs = getGeminiRetryDelaySeconds(response, errorPayload) * 1000;
    const fallbackDelayMs = baseDelayMs * (2 ** (attempt - 1));
    const delayMs = providerDelayMs > 0 ? providerDelayMs : fallbackDelayMs;
    // Never retry earlier than the provider's requested delay. If it exceeds
    // our one-minute bound, return the response for normal failure handling.
    if (delayMs > maxDelayMs) return response;
    await sleepImpl(delayMs);
  }
  throw new Error("Gemini retry loop exited unexpectedly.");
}
