import { describe, it, expect } from "vitest";
import { gameConceptSpec } from "./gameConceptSpec";

describe("gameConceptSpec", () => {
  it("contains all required game concept sections in Burmese and English", () => {
    expect(gameConceptSpec).toBeDefined();
    const sections = ["title", "gameMechanics", "playerControls", "levelDesign", "scoringSystem"] as const;
    for (const section of sections) {
      expect(gameConceptSpec[section]).toBeDefined();
      expect(gameConceptSpec[section].en).toBeTruthy();
      expect(typeof gameConceptSpec[section].en).toBe("string");
      expect(gameConceptSpec[section].my).toBeTruthy();
      expect(typeof gameConceptSpec[section].my).toBe("string");
    }
  });

  it("ensures concepts are beginner-friendly and realistic for mobile devices", () => {
    expect(gameConceptSpec.playerControls.en.toLowerCase()).toContain("touch");
    expect(gameConceptSpec.gameMechanics.en.toLowerCase()).toContain("mobile");
    expect(gameConceptSpec.title.my).toBeTruthy();
  });
});