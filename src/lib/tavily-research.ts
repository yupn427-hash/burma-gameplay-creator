export type TavilyResult = {
  title: string;
  url: string;
  content: string;
  publishedDate: string | null;
  score: number | null;
};

export type TavilyImage = { url: string; description: string };

export type TavilySearchResponse = {
  status: "ok" | "not_configured" | "credit_limit" | "unavailable";
  errorCode?: string;
  results: TavilyResult[];
  images: TavilyImage[];
  cached: boolean;
  creditsReserved: number;
};

type KvStore = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
};

export type TavilyEnv = {
  TAVILY_API_KEY?: string;
  TIKTOK_SESSIONS?: KvStore;
};

type TavilyPayload = {
  results?: Array<{
    title?: string;
    url?: string;
    content?: string;
    published_date?: string;
    score?: number;
    images?: Array<{ url?: string; description?: string }>;
  }>;
  images?: Array<{ url?: string; description?: string }>;
};

const DEFAULT_MONTHLY_LIMIT = 900;
const inFlight = new Map<string, Promise<TavilySearchResponse>>();
const localReservations = new Map<string, Promise<void>>();

function monthKey(now: Date): string {
  return `tavily:credits:${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

function secondsUntilNextUtcMonth(now: Date): number {
  return Math.max(60, Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1) - now.getTime()) / 1000));
}

async function hashKey(value: string): Promise<string> {
  try {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    return encodeURIComponent(value).slice(0, 180);
  }
}

export function isTavilyTimeSensitiveQuery(query: string): boolean {
  return /latest|current|today|this week|recent|news|patch|update|meta|tier list|tournament|esports|season|release/i.test(query);
}

/** Filter undated and stale research out of the self-improvement evidence path. */
export function filterFreshTavilyResults(
  results: TavilyResult[],
  now = Date.now(),
  maxAgeDays = 90,
): TavilyResult[] {
  const cutoff = now - maxAgeDays * 86_400_000;
  return results.filter((item) => {
    if (!item.publishedDate) return false;
    const published = Date.parse(item.publishedDate);
    return Number.isFinite(published) && published <= now + 86_400_000 && published >= cutoff;
  });
}

async function reserveMonthlyCredit(env: TavilyEnv, now: Date): Promise<boolean> {
  const kv = env.TIKTOK_SESSIONS;
  if (!kv) return true; // Keep search usable in local/dev environments without KV.
  const key = monthKey(now);
  const previous = localReservations.get(key) ?? Promise.resolve();
  let releaseTurn!: () => void;
  const turn = new Promise<void>((resolve) => { releaseTurn = resolve; });
  const tail = previous.then(() => turn);
  localReservations.set(key, tail);
  await previous;
  try {
    const raw = await kv.get(key);
    const used = Math.max(0, Number.parseInt(raw ?? "0", 10) || 0);
    if (used >= DEFAULT_MONTHLY_LIMIT) return false;
    await kv.put(key, String(used + 1), { expirationTtl: secondsUntilNextUtcMonth(now) + 86_400 });
    return true;
  } catch (error) {
    // Fail closed when usage cannot be checked: an outage must not spend
    // unmetered credits. The in-flight request still receives a safe fallback.
    console.warn("Tavily monthly credit check unavailable", error instanceof Error ? error.name : "UnknownError");
    return false;
  } finally {
    releaseTurn();
    if (localReservations.get(key) === tail) localReservations.delete(key);
  }
}

/** Refund a reservation when Tavily explicitly rejects the request. */
async function refundMonthlyCredit(env: TavilyEnv, now: Date): Promise<void> {
  const kv = env.TIKTOK_SESSIONS;
  if (!kv) return;
  const key = monthKey(now);
  const previous = localReservations.get(key) ?? Promise.resolve();
  let releaseTurn!: () => void;
  const turn = new Promise<void>((resolve) => { releaseTurn = resolve; });
  const tail = previous.then(() => turn);
  localReservations.set(key, tail);
  await previous;
  try {
    const raw = await kv.get(key);
    const used = Math.max(0, Number.parseInt(raw ?? "0", 10) || 0);
    await kv.put(key, String(Math.max(0, used - 1)), { expirationTtl: secondsUntilNextUtcMonth(now) + 86_400 });
  } catch (error) {
    console.warn("Tavily credit reservation refund failed", error instanceof Error ? error.name : "UnknownError");
  } finally {
    releaseTurn();
    if (localReservations.get(key) === tail) localReservations.delete(key);
  }
}
function safeImageUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

/**
 * Basic Tavily Search with isolate-level request coalescing, KV response cache,
 * and a conservative monthly KV credit counter. KV is eventually consistent
 * across Worker isolates, so the monthly counter is a safety buffer, not a
 * transactional global quota.
 */
export async function searchTavily(
  env: TavilyEnv,
  query: string,
  options: { includeImages?: boolean; maxResults?: number; cacheTtlSeconds?: number; maxAgeDays?: number; signal?: AbortSignal } = {},
): Promise<TavilySearchResponse> {
  const normalizedQuery = query.trim().replace(/\\s+/g, " ").slice(0, 400);
  if (!env.TAVILY_API_KEY) {
    return { status: "not_configured", results: [], images: [], cached: false, creditsReserved: 0 };
  }
  if (!normalizedQuery) {
    return { status: "unavailable", results: [], images: [], cached: false, creditsReserved: 0 };
  }

  const includeImages = options.includeImages === true;
  const maxResults = Math.max(1, Math.min(options.maxResults ?? 5, 8));
  const cacheTtl = options.cacheTtlSeconds ?? (isTavilyTimeSensitiveQuery(normalizedQuery) ? 900 : 86_400);
  const cacheMaterial = `v2|${normalizedQuery.toLowerCase()}|${includeImages}|${maxResults}|${options.maxAgeDays ?? "all"}`;
  const digest = await hashKey(cacheMaterial);
  const cacheKey = `tavily:search:v2:${digest}`;
  const kv = env.TIKTOK_SESSIONS;

  if (kv) {
    try {
      const cached = await kv.get(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached) as TavilySearchResponse;
        return { ...parsed, cached: true, creditsReserved: 0 };
      }
    } catch (error) {
      console.warn("Tavily cache read failed", error instanceof Error ? error.name : "UnknownError");
    }
  }

  const currentFlight = inFlight.get(digest);
  if (currentFlight) return currentFlight;

  const operation = (async (): Promise<TavilySearchResponse> => {
    const now = new Date();
    const reserved = await reserveMonthlyCredit(env, now);
    if (!reserved) return { status: "credit_limit", results: [], images: [], cached: false, creditsReserved: 0 };

    try {
      const response = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(8_000)]) : AbortSignal.timeout(8_000),
        body: JSON.stringify({
          api_key: env.TAVILY_API_KEY,
          query: normalizedQuery,
          search_depth: "basic",
          topic: "general",
          max_results: maxResults,
          include_answer: false,
          include_published_date: true,
          include_raw_content: false,
          include_images: includeImages,
          include_image_descriptions: includeImages,
        }),
      });
      if (!response.ok) {
        await refundMonthlyCredit(env, now);
        console.warn("Tavily search unavailable", { status: response.status });
        return { status: "unavailable", errorCode: String(response.status), results: [], images: [], cached: false, creditsReserved: 0 };
      }

      const payload = await response.json() as TavilyPayload;
      const results = (payload.results ?? []).flatMap((item): TavilyResult[] => {
        if (!item.title || !item.url || !item.content) return [];
        try {
          const url = new URL(item.url);
          if (url.protocol !== "https:" || url.username || url.password) return [];
        } catch { return []; }
        return [{
          title: item.title.slice(0, 240),
          url: item.url,
          content: item.content.slice(0, 1800),
          publishedDate: typeof item.published_date === "string" ? item.published_date.slice(0, 40) : null,
          score: typeof item.score === "number" && Number.isFinite(item.score) ? item.score : null,
        }];
      });
      const imageMap = new Map<string, TavilyImage>();
      if (includeImages) {
        for (const image of [...(payload.images ?? []), ...(payload.results ?? []).flatMap((item) => item.images ?? [])]) {
          if (safeImageUrl(image.url) && !imageMap.has(image.url)) {
            imageMap.set(image.url, { url: image.url, description: (image.description ?? "").slice(0, 240) });
          }
        }
      }
      const result: TavilySearchResponse = {
        status: "ok",
        results,
        images: [...imageMap.values()].slice(0, 16),
        cached: false,
        creditsReserved: 1,
      };
      if (kv) {
        try { await kv.put(cacheKey, JSON.stringify(result), { expirationTtl: cacheTtl }); }
        catch (error) { console.warn("Tavily cache write failed", error instanceof Error ? error.name : "UnknownError"); }
      }
      console.info("Tavily search completed", { resultCount: results.length, imageCount: result.images.length, cached: false });
      return result;
    } catch (error) {
      if (options.signal?.aborted) throw error;
      console.warn("Tavily search error", { errorName: error instanceof Error ? error.name : "UnknownError" });
      return { status: "unavailable", results: [], images: [], cached: false, creditsReserved: 1 };
    }
  })();

  inFlight.set(digest, operation);
  try {
    return await operation;
  } finally {
    inFlight.delete(digest);
  }
}
