import { describe, expect, it } from "vitest";
import { SUPPORTED_HERO_GAMES, getHeroGameContext, isSupportedHeroGame, requireSupportedHeroGame, resolveSupportedHeroGame } from "./hero-game-support";

describe("Honor of Kings only Hero Encyclopedia scope", () => {
  it("supports exactly one game: Honor of Kings Global", () => {
    expect(SUPPORTED_HERO_GAMES).toHaveLength(1);
    expect(SUPPORTED_HERO_GAMES[0].id).toBe("hok");
    expect(SUPPORTED_HERO_GAMES[0].canonicalName).toBe("Honor of Kings");
    expect(SUPPORTED_HERO_GAMES[0].edition).toBe("Global");
  });

  it.each([
    ["Honor of Kings", "hok"],
    ["Honor of King", "hok"],
    ["HoK", "hok"],
    ["HOK", "hok"],
  ])("resolves %s to %s", (input, expected) => {
    expect(resolveSupportedHeroGame(input)?.id).toBe(expected);
  });

  it.each(["League of Legends", "PUBG", "Honor of Kings China", "", "Some Other Game"])(
    "rejects unsupported or ambiguous game name %s",
    (input) => {
      expect(isSupportedHeroGame(input)).toBe(false);
      expect(() => requireSupportedHeroGame(input)).toThrow();
    },
  );

  it("keeps Honor of Kings scoped to Global and explicitly blocks regional data mixing", () => {
    const context = getHeroGameContext(requireSupportedHeroGame("HOK"));
    expect(context).toContain("Honor of Kings (Global)");
    expect(context).toContain("restricted to Honor of Kings Global only");
    expect(context).toContain("regional edition");
    expect(context).toContain("patch identifier and publication date");
    expect(context).toContain("arcana");
    expect(context).not.toContain("emblems");
    expect(context).not.toContain("talents");
  });
});
