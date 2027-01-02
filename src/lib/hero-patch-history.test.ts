import { describe, expect, it } from "vitest";
import { requireSupportedHeroGame } from "./hero-game-support";
import { sanitizeHeroPatchHistory, type DatedHeroPatchSource } from "./hero-patch-history";

const official: DatedHeroPatchSource = {
  title: "Honor of Kings Global Update 1.2",
  url: "https://www.honorofkings.com/global-en/news/update-1-2",
  publishedAt: "2026-12-05",
  snippet: "Global update 1.2 adjusts several hero abilities and item interactions.",
};

function candidate(overrides: { patchVersion?: string; sourceUrl?: string } = {}) {
  return {
    patchVersion: overrides.patchVersion ?? "1.2",
    sourceUrl: overrides.sourceUrl ?? official.url,
  };
}

describe("verified Hero patch history", () => {
  it("accepts a dated official source only when the version appears in its retrieved excerpt", () => {
    const result = sanitizeHeroPatchHistory(requireSupportedHeroGame("Honor of Kings"), [candidate()], [official]);
    expect(result).toEqual([{
      patchVersion: "1.2",
      publishedAt: "2026-12-05",
      summary: official.snippet,
      sourceTitle: official.title,
      sourceUrl: official.url,
    }]);
  });

  it("rejects secondary, undated, invalid-date, and version-mismatched sources", () => {
    const secondary = { ...official, url: "https://example.com/honor-of-kings/update-1-2" };
    const undated = { ...official, publishedAt: undefined };
    const invalidDate = { ...official, publishedAt: "2026-02-30" };
    expect(sanitizeHeroPatchHistory(requireSupportedHeroGame("Honor of Kings"), [candidate()], [secondary])).toHaveLength(0);
    expect(sanitizeHeroPatchHistory(requireSupportedHeroGame("Honor of Kings"), [candidate()], [undated])).toHaveLength(0);
    expect(sanitizeHeroPatchHistory(requireSupportedHeroGame("Honor of Kings"), [candidate()], [invalidDate])).toHaveLength(0);
    expect(sanitizeHeroPatchHistory(requireSupportedHeroGame("Honor of Kings"), [candidate({ patchVersion: "1.3" })], [official])).toHaveLength(0);
  });

  it("deduplicates identical version/date entries and sorts newest first", () => {
    const older = { ...official, title: "Update 1.1", url: "https://www.honorofkings.com/global-en/news/update-1-1", publishedAt: "2026-11-01", snippet: "Update 1.1 changes." };
    const newer = { ...official, title: "Update 1.2", publishedAt: "2026-12-05", snippet: "Update 1.2 changes." };
    const result = sanitizeHeroPatchHistory(requireSupportedHeroGame("Honor of Kings"), [
      candidate({ patchVersion: "1.1", sourceUrl: older.url }),
      candidate(),
      candidate(),
    ], [older, newer]);
    expect(result.map((entry) => entry.patchVersion)).toEqual(["1.2", "1.1"]);
  });
});
