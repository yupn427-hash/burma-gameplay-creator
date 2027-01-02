import { describe, expect, it } from "vitest";
import { requireSupportedHeroGame } from "./hero-game-support";
import { sanitizeHeroMatchups, type HeroMatchupCandidate } from "./hero-matchup";

const official = { title: "Official Honor of Kings hero directory", url: "https://world.honorofkings.com/ipworld/en/m/champion.html" };
const secondary = { title: "Community guide", url: "https://example.com/honor-of-kings/xiao-qiao" };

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
    const result = sanitizeHeroMatchups(requireSupportedHeroGame("Honor of Kings"), "Xiao Qiao", [matchup()], [official]);
    expect(result).toHaveLength(1);
    expect(result[0].evidenceLevel).toBe("official");
    expect(result[0].evidenceUrls).toEqual([official.url]);
  });

  it("marks trusted secondary evidence separately from official evidence", () => {
    const result = sanitizeHeroMatchups(requireSupportedHeroGame("Honor of Kings"), "Xiao Qiao", [matchup({ evidenceUrls: [secondary.url] })], [secondary]);
    expect(result[0].evidenceLevel).toBe("secondary");
  });

  it("strips fabricated URLs and leaves unsupported matchup claims unverified", () => {
    const result = sanitizeHeroMatchups(requireSupportedHeroGame("Honor of Kings"), "Xiao Qiao", [matchup({ evidenceUrls: ["https://invented.example/fake"] })], [official]);
    expect(result[0].evidenceUrls).toEqual([]);
    expect(result[0].evidenceLevel).toBe("unverified");
  });

  it("rejects self-matchups and duplicate opponent names", () => {
    const result = sanitizeHeroMatchups(requireSupportedHeroGame("Honor of Kings"), "Xiao Qiao", [
      matchup({ opponentHero: "Xiao Qiao" }),
      matchup(),
      matchup({ opponentHero: " diaochan " }),
    ], [official]);
    expect(result).toHaveLength(1);
  });

  it("strips unsafe evidence URLs even on the official host", () => {
    const unsafe = { title: "Insecure", url: "http://world.honorofkings.com/ipworld/en/m/champion.html" };
    const result = sanitizeHeroMatchups(requireSupportedHeroGame("Honor of Kings"), "Xiao Qiao", [
      matchup({ evidenceUrls: [unsafe.url] }),
    ], [unsafe]);
    expect(result[0].evidenceUrls).toEqual([]);
    expect(result[0].evidenceLevel).toBe("unverified");
  });

  it("caps matchup output at twelve entries", () => {
    const candidates = Array.from({ length: 15 }, (_, index) => matchup({ opponentHero: `Hero ${index}` }));
    expect(sanitizeHeroMatchups(requireSupportedHeroGame("Honor of Kings"), "Xiao Qiao", candidates, [official])).toHaveLength(12);
  });
});
