import { describe, expect, it } from "vitest";
import { requireSupportedHeroGame } from "./hero-game-support";
import { sanitizeHeroMatchups, type HeroMatchupCandidate } from "./hero-matchup";

const official = { title: "Official HoK Hero page", url: "https://world.honorofkings.com/ipworld/en/m/champion.html" };
const secondary = { title: "Community guide", url: "https://liquipedia.net/honorofkings/Shangguan" };

function matchup(overrides: Partial<HeroMatchupCandidate> = {}): HeroMatchupCandidate {
  return {
    opponentHero: "Diaochan",
    matchup: "favorable",
    phase: "all",
    reason: "The profile identifies a favorable interaction.",
    evidenceUrls: [official.url],
    ...overrides,
  };
}

describe("structured Hero matchup evidence", () => {
  it("marks a matchup official only when its exact evidence URL is a trusted official source", () => {
    const result = sanitizeHeroMatchups(requireSupportedHeroGame("HOK"), "Shangguan", [matchup()], [official]);
    expect(result).toHaveLength(1);
    expect(result[0].evidenceLevel).toBe("official");
    expect(result[0].evidenceUrls).toEqual([official.url]);
  });

  it("marks trusted secondary evidence separately from official evidence", () => {
    const result = sanitizeHeroMatchups(requireSupportedHeroGame("HOK"), "Shangguan", [matchup({ evidenceUrls: [secondary.url] })], [secondary]);
    expect(result[0].evidenceLevel).toBe("secondary");
  });

  it("strips fabricated URLs and leaves unsupported matchup claims unverified", () => {
    const result = sanitizeHeroMatchups(requireSupportedHeroGame("HOK"), "Shangguan", [matchup({ evidenceUrls: ["https://invented.example/fake"] })], [official]);
    expect(result[0].evidenceUrls).toEqual([]);
    expect(result[0].evidenceLevel).toBe("unverified");
  });

  it("rejects self-matchups and duplicate opponent names", () => {
    const result = sanitizeHeroMatchups(requireSupportedHeroGame("HOK"), "Shangguan", [
      matchup({ opponentHero: "Shangguan" }),
      matchup(),
      matchup({ opponentHero: " diaochan " }),
    ], [official]);
    expect(result).toHaveLength(1);
  });

  it("never marks a publisher domain belonging to a different game as official", () => {
    const otherGame = { title: "Other game", url: "https://www.dota2.com/heroes" };
    const result = sanitizeHeroMatchups(requireSupportedHeroGame("HOK"), "Shangguan", [
      matchup({ opponentHero: "Diaochan", evidenceUrls: [otherGame.url] }),
    ], [otherGame]);
    expect(result[0].evidenceUrls).toEqual([otherGame.url]);
    expect(result[0].evidenceLevel).toBe("secondary");
  });

  it("caps matchup output at twelve entries", () => {
    const candidates = Array.from({ length: 15 }, (_, index) => matchup({ opponentHero: `Hero ${index}` }));
    expect(sanitizeHeroMatchups(requireSupportedHeroGame("HOK"), "Shangguan", candidates, [official])).toHaveLength(12);
  });
});
