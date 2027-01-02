import { describe, expect, it } from "vitest";
import { requireSupportedHeroGame } from "./hero-game-support";
import { sanitizeHeroPatchHistory, type DatedHeroPatchSource } from "./hero-patch-history";

const official: DatedHeroPatchSource = {
  title: "Honor of Kings Update 7.40",
  url: "https://www.honorofkings.com/global-en/news/patch-740",
  publishedAt: "2026-12-05",
  snippet: "Gameplay update 7.40 adjusts several hero abilities and item interactions.",
};

function candidate(overrides: { patchVersion?: string; sourceUrl?: string } = {}) {
  return {
    patchVersion: overrides.patchVersion ?? "7.40",
    sourceUrl: overrides.sourceUrl ?? official.url,
  };
}

describe("verified Hero patch history", () => {
  it("accepts a dated official source only when the version appears in its retrieved excerpt", () => {
    const result = sanitizeHeroPatchHistory(requireSupportedHeroGame("HOK"), [candidate()], [official]);
    expect(result).toEqual([{
      patchVersion: "7.40",
      publishedAt: "2026-12-05",
      summary: official.snippet,
      sourceTitle: official.title,
      sourceUrl: official.url,
    }]);
  });

  it("rejects secondary, undated, invalid-date, and version-mismatched sources", () => {
    const secondary = { ...official, url: "https://liquipedia.net/honorofkings/Main_Page" };
    const undated = { ...official, publishedAt: undefined };
    const invalidDate = { ...official, publishedAt: "2026-02-30" };
    expect(sanitizeHeroPatchHistory(requireSupportedHeroGame("HOK"), [candidate()], [secondary])).toHaveLength(0);
    expect(sanitizeHeroPatchHistory(requireSupportedHeroGame("HOK"), [candidate()], [undated])).toHaveLength(0);
    expect(sanitizeHeroPatchHistory(requireSupportedHeroGame("HOK"), [candidate()], [invalidDate])).toHaveLength(0);
    expect(sanitizeHeroPatchHistory(requireSupportedHeroGame("HOK"), [candidate({ patchVersion: "7.41" })], [official])).toHaveLength(0);
  });

  it("rejects publisher pages belonging to another game", () => {
    const otherGame = { ...official, url: "https://www.dota2.com/newsentry/patch-740" };
    const result = sanitizeHeroPatchHistory(requireSupportedHeroGame("HOK"), [candidate({ sourceUrl: otherGame.url })], [otherGame]);
    expect(result).toHaveLength(0);
  });

  it("deduplicates identical version/date entries and sorts newest first", () => {
    const older = { ...official, title: "Patch 7.39", url: "https://www.honorofkings.com/global-en/news/patch-739", publishedAt: "2026-11-01", snippet: "Patch 7.39 changes." };
    const newer = { ...official, title: "Patch 7.40", publishedAt: "2026-12-05", snippet: "Patch 7.40 changes." };
    const result = sanitizeHeroPatchHistory(requireSupportedHeroGame("HOK"), [
      candidate({ patchVersion: "7.39", sourceUrl: older.url }),
      candidate(),
      candidate(),
    ], [older, newer]);
    expect(result.map((entry) => entry.patchVersion)).toEqual(["7.40", "7.39"]);
  });
});
