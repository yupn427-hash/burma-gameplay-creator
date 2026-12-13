import { describe, expect, it } from "vitest";
import { requireSupportedHeroGame } from "./hero-game-support";
import { sanitizeHeroMatchups, type HeroMatchupCandidate } from "./hero-matchup";

const official = { title: "Official Dota Hero page", url: "https://www.dota2.com/heroes" };
const secondary = { title: "Community guide", url: "https://liquipedia.net/dota2/Anti-Mage" };

function matchup(overrides: Partial<HeroMatchupCandidate> = {}): HeroMatchupCandidate {
  return {
    opponentHero: "Anti-Mage",
    matchup: "favorable",
    phase: "all",
    reason: "The profile identifies a favorable interaction.",
    evidenceUrls: [official.url],
    ...overrides,
  };
}

describe("structured Hero matchup evidence", () => {
  it("marks a matchup official only when its exact evidence URL is a trusted official source", () => {
    const result = sanitizeHeroMatchups(requireSupportedHeroGame("Dota 2"), "Crystal Maiden", [matchup()], [official]);
    expect(result).toHaveLength(1);
    expect(result[0].evidenceLevel).toBe("official");
    expect(result[0].evidenceUrls).toEqual([official.url]);
  });

  it("marks trusted secondary evidence separately from official evidence", () => {
    const result = sanitizeHeroMatchups(requireSupportedHeroGame("Dota 2"), "Crystal Maiden", [matchup({ evidenceUrls: [secondary.url] })], [secondary]);
    expect(result[0].evidenceLevel).toBe("secondary");
  });

  it("strips fabricated URLs and leaves unsupported matchup claims unverified", () => {
    const result = sanitizeHeroMatchups(requireSupportedHeroGame("Dota 2"), "Crystal Maiden", [matchup({ evidenceUrls: ["https://invented.example/fake"] })], [official]);
    expect(result[0].evidenceUrls).toEqual([]);
    expect(result[0].evidenceLevel).toBe("unverified");
  });

  it("rejects self-matchups and duplicate opponent names", () => {
    const result = sanitizeHeroMatchups(requireSupportedHeroGame("Dota 2"), "Crystal Maiden", [
      matchup({ opponentHero: "Crystal Maiden" }),
      matchup(),
      matchup({ opponentHero: " anti-mage " }),
    ], [official]);
    expect(result).toHaveLength(1);
  });

  it("rejects a publisher domain belonging to a different supported game", () => {
    const result = sanitizeHeroMatchups(requireSupportedHeroGame("MLBB"), "Layla", [
      matchup({ opponentHero: "Miya", evidenceUrls: [official.url] }),
    ], [official]);
    expect(result[0].evidenceUrls).toEqual([]);
    expect(result[0].evidenceLevel).toBe("unverified");
  });

  it("caps matchup output at twelve entries", () => {
    const candidates = Array.from({ length: 15 }, (_, index) => matchup({ opponentHero: `Hero ${index}` }));
    expect(sanitizeHeroMatchups(requireSupportedHeroGame("Dota 2"), "Crystal Maiden", candidates, [official])).toHaveLength(12);
  });
});
