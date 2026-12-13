import { describe, expect, it } from "vitest";
import { sanitizeHeroBuild, type HeroBuildItemCandidate } from "./hero-build";

function item(overrides: Partial<HeroBuildItemCandidate> = {}): HeroBuildItemCandidate {
  return {
    name: "Arcane Boots",
    imageUrl: "https://cdn.example.com/arcane-boots.png",
    reason: "Provides mana sustain for the team.",
    phase: "early",
    priority: 2,
    alternatives: ["Power Treads", "Phase Boots"],
    ...overrides,
  };
}

describe("Hero build normalization", () => {
  it("keeps phase, purchase priority, and situational alternatives", () => {
    const result = sanitizeHeroBuild([item()]);
    expect(result[0]).toMatchObject({ phase: "early", priority: 2, alternatives: ["Power Treads", "Phase Boots"] });
  });

  it("removes duplicate item names and caps the build at six items", () => {
    const result = sanitizeHeroBuild([
      item({ name: "Arcane Boots" }),
      item({ name: " arcane boots " }),
      ...Array.from({ length: 7 }, (_, index) => item({ name: "Item " + index, priority: index + 1 })),
    ]);
    expect(result).toHaveLength(6);
    expect(new Set(result.map((entry) => entry.name.toLowerCase())).size).toBe(6);
  });

  it("sorts by purchase priority and uses a safe fallback for invalid priorities", () => {
    const result = sanitizeHeroBuild([
      item({ name: "Late Item", phase: "late", priority: 5 }),
      item({ name: "Early Item", phase: "early", priority: 1 }),
      item({ name: "Core Item", phase: "core", priority: 0 }),
    ]);
    expect(result.map((entry) => entry.name)).toEqual(["Early Item", "Core Item", "Late Item"]);
    expect(result.find((entry) => entry.name === "Core Item")?.priority).toBe(3);
  });

  it("drops unsafe image URLs and duplicate or empty alternatives", () => {
    const result = sanitizeHeroBuild([item({
      imageUrl: "javascript:alert(1)",
      alternatives: ["", "Power Treads", "Power Treads", "Phase Boots", "Extra Item", "Too Many"],
    })]);
    expect(result[0].imageUrl).toBe("");
    expect(result[0].alternatives).toEqual(["Power Treads", "Phase Boots", "Extra Item"]);
  });

  it("rejects empty items and invalid phases", () => {
    expect(sanitizeHeroBuild([item({ name: " " }), item({ name: "Invalid", phase: "unknown" as HeroBuildItemCandidate["phase"] })])).toEqual([]);
  });
});
