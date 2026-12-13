import { describe, expect, it } from "vitest";
import { getHeroGameContext, isSupportedHeroGame, requireSupportedHeroGame, resolveSupportedHeroGame } from "./hero-game-support";

describe("three-game Hero Encyclopedia scope", () => {
  it.each([
    ["Dota 2", "dota2"],
    ["DOTA2", "dota2"],
    ["Mobile Legends: Bang Bang", "mlbb"],
    ["MLBB", "mlbb"],
    ["Honor of Kings", "hok"],
    ["HoK", "hok"],
  ])("resolves %s to %s", (input, expected) => {
    expect(resolveSupportedHeroGame(input)?.id).toBe(expected);
  });

  it.each(["League of Legends", "PUBG", "Honor of Kings China", "", "Mobile Legends Adventure"])(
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
  });

  it("provides different game-system guidance without cross-game mechanics", () => {
    const dota = getHeroGameContext(requireSupportedHeroGame("Dota 2"));
    const mlbb = getHeroGameContext(requireSupportedHeroGame("MLBB"));
    const hok = getHeroGameContext(requireSupportedHeroGame("HOK"));

    expect(dota).toContain("talents");
    expect(dota).not.toContain("arcana");
    expect(dota).not.toContain("emblems");
    expect(mlbb).toContain("battle spells");
    expect(mlbb).toContain("emblems");
    expect(mlbb).not.toContain("arcana");
    expect(hok).toContain("arcana");
    expect(hok).not.toContain("emblems");
    expect(hok).not.toContain("talents");
  });
});
