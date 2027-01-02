import { describe, expect, it } from "vitest";
import { getHeroGameContext, isSupportedHeroGame, requireSupportedHeroGame, resolveSupportedHeroGame } from "./hero-game-support";

describe("Honor of Kings only Hero Encyclopedia scope", () => {
  it.each([
    ["Honor of Kings", "hok"],
    ["HoK", "hok"],
  ])("resolves %s to %s", (input, expected) => {
    expect(resolveSupportedHeroGame(input)?.id).toBe(expected);
  });

  it.each(["Dota 2", "Mobile Legends: Bang Bang", "MLBB", "League of Legends", "PUBG", "Honor of Kings China", ""])(
    "rejects unsupported or ambiguous game name %s",
    (input) => {
      expect(isSupportedHeroGame(input)).toBe(false);
      expect(() => requireSupportedHeroGame(input)).toThrow();
    },
  );

  it("keeps Honor of Kings scoped to Global and explicitly blocks regional data mixing", () => {
    const context = getHeroGameContext(requireSupportedHeroGame("HOK"));
    expect(context).toContain("Honor of Kings (Global)");
    expect(context).toContain("regional edition");
    expect(context).toContain("patch identifier and publication date");
    expect(context).toContain("arcana");
    expect(context).not.toContain("emblems");
    expect(context).not.toContain("talents");
  });
});
