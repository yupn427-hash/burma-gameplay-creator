import { parseGeminiRetryDelay } from "./quota-policy.mjs";

export const GEMINI_RETRY_DELAY_MS = 5000;
const RETRYABLE_HTTP_STATUSES = new Set([429, 503]);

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
 * Perform exactly one retry, and only for HTTP 429 or 503.
 * Network errors, malformed responses, authentication failures and every
 * other status are returned/thrown without another attempt.
 */
export async function fetchGeminiWithRetry(url, options, {
  fetchImpl = fetch,
  sleepImpl = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  maxAttempts = 2,
} = {}) {
  if (typeof fetchImpl !== "function" || typeof sleepImpl !== "function") {
    throw new Error("Gemini retry requires fetch and sleep functions.");
  }
  if (maxAttempts !== 2) {
    throw new Error("Gemini retry is fixed at one retry (two total attempts).");
  }

  const firstResponse = await fetchImpl(url, options);
  if (!RETRYABLE_HTTP_STATUSES.has(Number(firstResponse?.status))) {
    return firstResponse;
  }

  await sleepImpl(GEMINI_RETRY_DELAY_MS);
  return fetchImpl(url, options);
}
