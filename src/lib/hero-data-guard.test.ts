import { describe, expect, it } from "vitest";
import {
  enforceHeroDataRateLimit,
  getNegativeCachedHeroError,
  setNegativeCachedHeroError,
  HERO_DATA_MINUTE_LIMIT,
} from "./hero-data-guard";

const req = (ip: string) =>
  new Request("https://example.com/api/hero-data", { headers: { "cf-connecting-ip": ip } });

describe("hero-data guard", () => {
  it("allows up to the minute limit in-isolate, then rejects", async () => {
    const now = 1_700_000_040_000;
    for (let i = 0; i < HERO_DATA_MINUTE_LIMIT; i++) {
      await enforceHeroDataRateLimit(req("203.0.113.7"), undefined, now);
    }
    await expect(enforceHeroDataRateLimit(req("203.0.113.7"), undefined, now)).rejects.toThrow("Hero");
    await expect(enforceHeroDataRateLimit(req("203.0.113.8"), undefined, now)).resolves.toBeUndefined();
    await expect(
      enforceHeroDataRateLimit(req("203.0.113.7"), undefined, now + 61_000),
    ).resolves.toBeUndefined();
  });

  it("negative-caches 404 errors briefly", () => {
    setNegativeCachedHeroError("honor of kings|nope|my", "မတွေ့ပါ", 1_000);
    expect(getNegativeCachedHeroError("honor of kings|nope|my", 2_000)).toBe("မတွေ့ပါ");
    expect(getNegativeCachedHeroError("honor of kings|nope|my", 200_000)).toBeNull();
  });
});
