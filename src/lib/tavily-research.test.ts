import { afterEach, describe, expect, it, vi } from "vitest";
import { filterFreshTavilyResults, isTavilyTimeSensitiveQuery, searchTavily, searchWeb } from "./tavily-research";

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
    expect(isTavilyTimeSensitiveQuery("latest Honor of Kings patch notes")).toBe(true);
    expect(isTavilyTimeSensitiveQuery("Honor of Kings Global Angela official hero profile lore story skills abilities role gameplay items equipment counters guide")).toBe(false);
    expect(isTavilyTimeSensitiveQuery("general creator storytelling tips")).toBe(false);
  });
});

describe("Tavily request caching and credit protection", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps concurrent requests independent and serves completed results from KV cache", async () => {
    const store = new Map<string, string>();
    const kv = {
      get: async (key: string) => store.get(key) ?? null,
      put: async (key: string, value: string) => { store.set(key, value); },
    };
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      // Keep the first upstream call pending so the second request also passes
      // its KV cache read before either response can populate the cache.
      await new Promise((resolve) => setTimeout(resolve, 20));
      return new Response(JSON.stringify({
        results: [{
          title: "Official game update",
          url: "https://publisher.example/patch",
          content: "Patch details",
          published_date: "2026-11-20",
          score: 0.95,
        }],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    });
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
    expect(fetchMock).toHaveBeenCalledTimes(2);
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


describe("Brave Search fallback", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses Brave when Tavily is not configured", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      expect(url).toContain("api.search.brave.com/res/v1/web/search");
      expect(new Headers(init?.headers).get("X-Subscription-Token")).toBe("brave-test-key");
      return new Response(JSON.stringify({
        web: { results: [{
          title: "Official game update",
          url: "https://publisher.example/update",
          description: "Verified update details",
          page_age: "2026-11-20T00:00:00Z",
        }] },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await searchWeb({ BRAVE_SEARCH_API_KEY: "brave-test-key" }, "latest game update");

    expect(result.status).toBe("ok");
    expect(result.provider).toBe("brave");
    expect(result.results[0]).toMatchObject({
      title: "Official game update",
      publishedDate: "2026-11-20T00:00:00.000Z",
    });
    expect(result.images).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to Brave when Tavily explicitly fails", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("Tavily unavailable", { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        web: { results: [{ title: "Backup result", url: "https://example.com/backup", description: "Backup text" }] },
      }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await searchWeb({
      TAVILY_API_KEY: "tavily-test-key",
      BRAVE_SEARCH_API_KEY: "brave-test-key",
    }, "backup test");

    expect(result.status).toBe("ok");
    expect(result.provider).toBe("brave");
    expect(result.results[0]?.title).toBe("Backup result");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not call Brave when Tavily succeeds", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      results: [{ title: "Primary result", url: "https://example.com/primary", content: "Primary text" }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await searchWeb({
      TAVILY_API_KEY: "tavily-test-key",
      BRAVE_SEARCH_API_KEY: "brave-test-key",
    }, "primary test");

    expect(result.status).toBe("ok");
    expect(result.provider).toBe("tavily");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
