import { describe, expect, it } from "vitest";
import { enforceAnonymousAiRateLimit, type AiRateLimitStore } from "./ai-rate-limit";

class MemoryStore implements AiRateLimitStore {
  values = new Map<string, string>();
  async get(key: string) { return this.values.get(key) ?? null; }
  async put(key: string, value: string) { this.values.set(key, value); }
}

describe("anonymous AI rate limit", () => {
  it("allows requests within both windows", async () => {
    const store = new MemoryStore();
    const request = new Request("https://example.test", { headers: { "cf-connecting-ip": "203.0.113.10" } });
    await expect(enforceAnonymousAiRateLimit(request, store, { minuteLimit: 2, dailyLimit: 3, now: 1_700_000_000_000 })).resolves.toBeUndefined();
    await expect(enforceAnonymousAiRateLimit(request, store, { minuteLimit: 2, dailyLimit: 3, now: 1_700_000_000_000 })).resolves.toBeUndefined();
  });

  it("blocks requests after the per-minute allowance", async () => {
    const store = new MemoryStore();
    const request = new Request("https://example.test", { headers: { "cf-connecting-ip": "203.0.113.11" } });
    const options = { minuteLimit: 1, dailyLimit: 5, now: 1_700_000_000_000 };
    await enforceAnonymousAiRateLimit(request, store, options);
    await expect(enforceAnonymousAiRateLimit(request, store, options)).rejects.toThrow("ခဏအတွင်း");
  });

  it("uses a shared conservative bucket when the edge IP header is missing", async () => {
    const store = new MemoryStore();
    const first = new Request("https://example.test");
    const second = new Request("https://example.test");
    const options = { minuteLimit: 1, dailyLimit: 5, now: 1_700_000_000_000 };
    await enforceAnonymousAiRateLimit(first, store, options);
    await expect(enforceAnonymousAiRateLimit(second, store, options)).rejects.toThrow("ခဏအတွင်း");
  });

  it("blocks requests after the daily allowance even when the minute window resets", async () => {
    const store = new MemoryStore();
    const request = new Request("https://example.test", { headers: { "cf-connecting-ip": "203.0.113.12" } });
    await enforceAnonymousAiRateLimit(request, store, { minuteLimit: 5, dailyLimit: 1, now: 1_700_000_000_000 });
    await expect(enforceAnonymousAiRateLimit(request, store, {
      minuteLimit: 5,
      dailyLimit: 1,
      now: 1_700_000_061_000,
    })).rejects.toThrow("နေ့စဉ် AI");
  });

  it("allows requests beyond the daily window when dailyLimit is disabled", async () => {
    const store = new MemoryStore();
    const request = new Request("https://example.test", { headers: { "cf-connecting-ip": "203.0.113.14" } });
    await enforceAnonymousAiRateLimit(request, store, { minuteLimit: 2, dailyLimit: null, now: 1_700_000_000_000 });
    await enforceAnonymousAiRateLimit(request, store, { minuteLimit: 2, dailyLimit: null, now: 1_700_000_061_000 });
    expect([...store.values.keys()].some((key) => key.includes(":day:"))).toBe(false);
  });

  it("stores a hashed client identifier rather than the raw IP address", async () => {
    const store = new MemoryStore();
    const request = new Request("https://example.test", { headers: { "cf-connecting-ip": "203.0.113.13" } });
    await enforceAnonymousAiRateLimit(request, store, { now: 1_700_000_000_000 });
    expect([...store.values.keys()].join(" ")).not.toContain("203.0.113.13");
  });

  it("fails closed when the KV store is unavailable", async () => {
    const request = new Request("https://example.test");
    await expect(enforceAnonymousAiRateLimit(request, undefined)).rejects.toThrow("လုံခြုံရေးစနစ်");
  });
});
