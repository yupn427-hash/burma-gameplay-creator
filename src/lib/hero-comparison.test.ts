import { describe, expect, it } from "vitest";
import { buildHeroComparison } from "./hero-comparison";
import type { HeroEncyclopediaEntry } from "./services";

function profile(overrides: Partial<HeroEncyclopediaEntry> = {}): HeroEncyclopediaEntry {
  return {
    game: "Honor of Kings",
    hero: "Shangguan",
    heroImageUrl: "",
    overview: "Mobile mage profile",
    role: "Mid lane mage",
    difficulty: "High",
    lore: "",
    loreDetails: { origin: "", earlyLife: "", keyEvents: [], relationships: [], motivations: "", personality: "", storyArc: "", currentStatus: "", spoilerNote: "" },
    skills: [{ name: "Skill One", type: "Active", effect: "Dash", usage: "Use to reposition", imageUrl: "" }],
    combos: ["Skill one then ultimate"],
    build: ["Magic build"],
    buildItems: [{ name: "Item A", imageUrl: "", reason: "Core damage", phase: "core", priority: 2, alternatives: [] }],
    counters: ["Low mobility heroes"],
    threats: ["Hard crowd control"],
    matchupDetails: [],
    strengths: ["High mobility"],
    weaknesses: ["Requires execution"],
    patchNote: "Not verified",
    patchHistory: [],
    sources: [{ title: "Official hero page", url: "https://www.honorofkings.com/global-en/" }],
    ...overrides,
  };
}

describe("Hero comparison", () => {
  it("creates deterministic side-by-side profile sections without assigning a winner", () => {
    const result = buildHeroComparison(profile(), profile({ hero: "Diao Chan", role: "Mid lane mage", skills: [] }));
    expect(result.game).toBe("Honor of Kings");
    expect(result.leftHero).toBe("Shangguan");
    expect(result.rightHero).toBe("Diao Chan");
    expect(result.rows.find((row) => row.id === "skills")?.left).toHaveLength(1);
    expect(result.rows.find((row) => row.id === "skills")?.right).toHaveLength(0);
    expect(result.rows.find((row) => row.id === "build")?.left[0]).toContain("Item A");
    expect(result.rows.find((row) => row.id === "patchHistory")?.left).toEqual([]);
  });

  it("rejects cross-game comparisons", () => {
    expect(() => buildHeroComparison(profile(), profile({ game: "Dota 2", hero: "Pudge" }))).toThrow();
  });

  it("rejects comparing a hero with itself", () => {
    expect(() => buildHeroComparison(profile(), profile())).toThrow();
  });

  it("supports all three allowed Global games", () => {
    expect(buildHeroComparison(profile({ game: "Dota 2", hero: "Pudge" }), profile({ game: "Dota 2", hero: "Axe" })).game).toBe("Dota 2");
    expect(buildHeroComparison(profile({ game: "Mobile Legends: Bang Bang", hero: "Layla" }), profile({ game: "MLBB", hero: "Miya" })).game).toBe("Mobile Legends: Bang Bang");
  });
});
