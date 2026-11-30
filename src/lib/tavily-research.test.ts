import { afterEach, describe, expect, it, vi } from "vitest";
import { filterFreshTavilyResults, isTavilyTimeSensitiveQuery, searchTavily } from "./tavily-research";

describe("Tavily research freshness", () => {
  const now = Date.parse("2026-11-30T00:00:00.000Z");
  const sources = [
    { title: "Recent patch notes", url: "https://example.com/recent", content: "Recent details", publishedDate: "2026-11-20", score: 0.9 },
    { title: "Old patch notes", url: "https://example.com/old", content: "Old details", publishedDate: "2026-06-01", score: 0.8 },
    { title: "Undated page", url: "https://example.com/undated", content: "No date", publishedDate: null, score: 0.7 },
    { title: "Future page", url: "https://example.com/future", content: "Future date", publishedDate: "2027-01-01", score: 0.6 },
  ];

  it("keeps only sources with valid dates inside the requested freshness window", () => {
    expect(filterFreshTavilyResults(sources, now, 90).map((item) => item.title)).toEqual(["Recent patch notes"]);
  });

  it("recognizes patch-sensitive and current-information searches", () => {
    expect(isTavilyTimeSensitiveQuery("latest MLBB patch notes")).toBe(true);
    expect(isTavilyTimeSensitiveQuery("general creator storytelling tips")).toBe(false);
  });
});

describe("Tavily request caching and credit protection", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("coalesces duplicate requests and serves subsequent results from KV cache", async () => {
    const store = new Map<string, string>();
    const kv = {
      get: async (key: string) => store.get(key) ?? null,
      put: async (key: string, value: string) => { store.set(key, value); },
    };
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      results: [{
        title: "Official game update",
        url: "https://publisher.example/patch",
        content: "Patch details",
        published_date: "2026-11-20",
        score: 0.95,
      }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const env = { TAVILY_API_KEY: "test-key", TIKTOK_SESSIONS: kv };
    const [first, duplicate] = await Promise.all([
      searchTavily(env, "same query"),
      searchTavily(env, "same query"),
    ]);
    const cached = await searchTavily(env, "same query");

    expect(first.results).toHaveLength(1);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({ include_published_date: true });
    expect(duplicate.results).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cached.cached).toBe(true);
    expect(cached.creditsReserved).toBe(0);
  });

  it("refunds the monthly reservation when Tavily explicitly rejects a request", async () => {
    const now = new Date();
    const monthKey = "tavily:credits:" + now.getUTCFullYear() + "-" + String(now.getUTCMonth() + 1).padStart(2, "0");
    const store = new Map<string, string>();
    const kv = {
      get: async (key: string) => store.get(key) ?? null,
      put: async (key: string, value: string) => { store.set(key, value); },
    };
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Unauthorized", { status: 401 })));

    const result = await searchTavily({ TAVILY_API_KEY: "test-key", TIKTOK_SESSIONS: kv }, "rejected request");

    expect(result.status).toBe("unavailable");
    expect(result.errorCode).toBe("401");
    expect(Number(store.get(monthKey) ?? "0")).toBe(0);
  });
  it("blocks new requests after the monthly 900-credit budget is reached", async () => {
    const now = new Date();
    const monthKey = "tavily:credits:" + now.getUTCFullYear() + "-" + String(now.getUTCMonth() + 1).padStart(2, "0");
    const store = new Map<string, string>([[monthKey, "900"]]);
    const kv = {
      get: async (key: string) => store.get(key) ?? null,
      put: async (key: string, value: string) => { store.set(key, value); },
    };
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await searchTavily({ TAVILY_API_KEY: "test-key", TIKTOK_SESSIONS: kv }, "budget test");

    expect(result.status).toBe("credit_limit");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
