import { describe, expect, it } from "vitest";
import { classifyHeroEvidenceSource, isPatchEvidenceVerified, summarizeHeroEvidence } from "./hero-evidence";
import { requireSupportedHeroGame } from "./hero-game-support";

describe("Hero Encyclopedia source evidence", () => {
  it("recognizes only publisher-owned hosts as official per game", () => {
    expect(classifyHeroEvidenceSource(requireSupportedHeroGame("Dota 2"), { title: "Valve", url: "https://www.dota2.com/news" })).toBe("official");
    expect(classifyHeroEvidenceSource(requireSupportedHeroGame("MLBB"), { title: "Moonton", url: "https://play.mobilelegends.com/lore/home" })).toBe("official");
    expect(classifyHeroEvidenceSource(requireSupportedHeroGame("HOK"), { title: "HoK", url: "https://world.honorofkings.com/ipworld/en/m/champion.html" })).toBe("official");
    expect(classifyHeroEvidenceSource(requireSupportedHeroGame("HOK"), { title: "Fake", url: "https://honorofkings.com.attacker.example/" })).toBe("secondary");
  });

  it("rejects unsafe URLs and malformed links", () => {
    const game = requireSupportedHeroGame("Dota 2");
    expect(classifyHeroEvidenceSource(game, { title: "HTTP", url: "http://www.dota2.com/news" })).toBe("invalid");
    expect(classifyHeroEvidenceSource(game, { title: "Credential URL", url: "https://user:pass@www.dota2.com/news" })).toBe("invalid");
    expect(classifyHeroEvidenceSource(game, { title: "Bad", url: "not a url" })).toBe("invalid");
  });

  it("groups verified official and secondary sources without duplicates", () => {
    const summary = summarizeHeroEvidence(requireSupportedHeroGame("MLBB"), [
      { title: "Official", url: "https://play.mobilelegends.com/lore/home" },
      { title: "Duplicate", url: "https://play.mobilelegends.com/lore/home" },
      { title: "Wiki", url: "https://liquipedia.net/mobilelegends/Main_Page" },
      { title: "Unsafe", url: "javascript:alert(1)" },
    ]);
    expect(summary.official).toHaveLength(1);
    expect(summary.secondary).toHaveLength(1);
    expect(summary.invalidCount).toBe(1);
  });

  it("requires an official source with a valid explicit publication date for patch verification", () => {
    const game = requireSupportedHeroGame("HOK");
    const sources = [{ title: "Patch", url: "https://www.honorofkings.com/global-en/" }];
    expect(isPatchEvidenceVerified(game, sources, {})).toBe(false);
    expect(isPatchEvidenceVerified(game, sources, { [sources[0].url]: "2026-12-01" })).toBe(true);
    expect(isPatchEvidenceVerified(game, sources, { [sources[0].url]: "last week" })).toBe(false);
    expect(isPatchEvidenceVerified(game, [{ title: "Wiki", url: "https://example.com/patch" }], { "https://example.com/patch": "2026-12-01" })).toBe(false);
  });
});
