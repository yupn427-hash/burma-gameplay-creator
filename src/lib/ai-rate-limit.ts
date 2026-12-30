export type AiRateLimitStore = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
};

export type AnonymousAiRateLimitOptions = {
  minuteLimit?: number;
  dailyLimit?: number | null;
  now?: number;
  /** KV key prefix; lets non-AI endpoints keep a separate bucket. */
  keyPrefix?: string;
  minuteMessage?: string;
};

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

async function fingerprint(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Apply fixed-window limits to anonymous AI traffic. Cloudflare KV is used
 * because the Worker already has a KV binding; the IP itself is never stored.
 * KV counters are best-effort (not atomic), so pair this with edge-level
 * rate limiting for protection against coordinated high-volume abuse.
 */
export async function enforceAnonymousAiRateLimit(
  request: Request,
  store: AiRateLimitStore | undefined,
  options: AnonymousAiRateLimitOptions = {},
): Promise<void> {
  if (!store) {
    throw new Error("AI လုံခြုံရေးစနစ်ကို မရရှိနိုင်သေးပါ။ ခဏအကြာတွင် ပြန်ကြိုးစားပါ။");
  }

  const minuteLimit = options.minuteLimit ?? 10;
  const dailyLimit = options.dailyLimit === null ? null : options.dailyLimit ?? 40;
  if (!Number.isInteger(minuteLimit) || minuteLimit < 1 ||
      (dailyLimit !== null && (!Number.isInteger(dailyLimit) || dailyLimit < 1))) {
    throw new Error("AI rate limit configuration is invalid.");
  }

  // Cloudflare supplies this header at the Worker edge. Missing values share
  // one conservative bucket instead of allowing callers to bypass the limit.
  const ip = request.headers.get("cf-connecting-ip")?.trim() || "unknown";
  const ipHash = await fingerprint(ip);
  const now = options.now ?? Date.now();
  const windows = [
    { name: "minute", duration: MINUTE_MS, limit: minuteLimit, message: options.minuteMessage ?? "ခဏအတွင်း AI အသုံးပြုမှုများလွန်းနေပါသည်။ တစ်မိနစ်အကြာ ပြန်ကြိုးစားပါ။" },
    ...(dailyLimit === null ? [] : [{ name: "day", duration: DAY_MS, limit: dailyLimit, message: "အမည်မသိအသုံးပြုသူအတွက် နေ့စဉ် AI အသုံးပြုခွင့် ပြည့်သွားပါပြီ။ နောက်နေ့မှ ပြန်ကြိုးစားပါ။" }]),
  ];

  for (const window of windows) {
    const windowStart = Math.floor(now / window.duration) * window.duration;
    const key = `${options.keyPrefix ?? "ai-anon:v1"}:${ipHash}:${window.name}:${windowStart}`;
    const rawCount = await store.get(key);
    const count = rawCount === null ? 0 : Number(rawCount);
    if (!Number.isSafeInteger(count) || count < 0) {
      throw new Error("AI အသုံးပြုမှုကန့်သတ်ချက်ကို စစ်ဆေးမရပါ။ ခဏအကြာတွင် ပြန်ကြိုးစားပါ။");
    }
    if (count >= window.limit) throw new Error(window.message);
    const ttl = Math.max(60, Math.ceil((windowStart + window.duration - now) / 1000) + 5);
    await store.put(key, String(count + 1), { expirationTtl: ttl });
  }
}
