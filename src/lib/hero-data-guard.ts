import { enforceAnonymousAiRateLimit, type AiRateLimitStore } from "./ai-rate-limit";

export const HERO_DATA_MINUTE_LIMIT = 60;
const NEGATIVE_CACHE_TTL_MS = 60_000;
const MAX_TRACKED_KEYS = 5_000;

// In-isolate fallback used when the KV binding is unavailable (local dev).
const isolateWindows = new Map<string, { windowStart: number; count: number }>();
const negativeCache = new Map<string, { message: string; expiresAt: number }>();

function prune(map: Map<string, unknown>) {
  if (map.size <= MAX_TRACKED_KEYS) return;
  const excess = map.size - MAX_TRACKED_KEYS;
  let removed = 0;
  for (const key of map.keys()) {
    map.delete(key);
    if (++removed >= excess) break;
  }
}

/**
 * Per-IP limit for /api/hero-data (~60/min). Uses the existing KV binding when
 * present so the limit holds across isolates; otherwise falls back to an
 * in-isolate fixed window. Throws with a user-facing message when exceeded.
 */
export async function enforceHeroDataRateLimit(
  request: Request,
  store: AiRateLimitStore | undefined,
  now: number = Date.now(),
): Promise<void> {
  if (store) {
    await enforceAnonymousAiRateLimit(request, store, {
      minuteLimit: HERO_DATA_MINUTE_LIMIT,
      dailyLimit: null,
      now,
      keyPrefix: "hero-data:v1",
      minuteMessage: "ခဏအတွင်း Hero ရှာဖွေမှုများလွန်းနေပါသည်။ တစ်မိနစ်အကြာ ပြန်ကြိုးစားပါ။",
    });
    return;
  }
  const ip = request.headers.get("cf-connecting-ip")?.trim() || "unknown";
  const windowStart = Math.floor(now / 60_000) * 60_000;
  const entry = isolateWindows.get(ip);
  if (!entry || entry.windowStart !== windowStart) {
    isolateWindows.set(ip, { windowStart, count: 1 });
    prune(isolateWindows);
    return;
  }
  entry.count += 1;
  if (entry.count > HERO_DATA_MINUTE_LIMIT) {
    throw new Error("ခဏအတွင်း Hero ရှာဖွေမှုများလွန်းနေပါသည်။ တစ်မိနစ်အကြာ ပြန်ကြိုးစားပါ။");
  }
}

export function getNegativeCachedHeroError(key: string, now: number = Date.now()): string | null {
  const entry = negativeCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= now) {
    negativeCache.delete(key);
    return null;
  }
  return entry.message;
}

export function setNegativeCachedHeroError(key: string, message: string, now: number = Date.now()): void {
  negativeCache.set(key, { message, expiresAt: now + NEGATIVE_CACHE_TTL_MS });
  prune(negativeCache);
}
