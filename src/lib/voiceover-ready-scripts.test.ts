import { describe, expect, it } from "vitest";
import { buildReadyScripts } from "./voiceover-ready-scripts";

const arli = {
  hero: "Arli",
  role: "Marksman · Farm Lane",
  skills: [
    { name: "Falling Leaves", type: "Passive" },
    { name: "Lithe Step", type: "Skill 1" },
    { name: "Maple Dance", type: "Skill 2" },
    { name: "Autumn Storm", type: "Ultimate" },
  ],
  build: ["Sparkforged Dagger", "Doomsday"],
  counters: ["Hou Yi"],
  threats: ["Lanling"],
};

describe("buildReadyScripts", () => {
  it("returns three variants for each of the five templates", () => {
    for (const id of ["hero-breakdown", "skill-combo-mastery", "ranked-match-plan", "positioning-mistakes", "matchups-team-synergy"]) {
      const scripts = buildReadyScripts(id, arli);
      expect(scripts).toHaveLength(3);
      for (const item of scripts) {
        expect(item.script).toContain("Arli");
        expect(item.script.length).toBeGreaterThan(80);
      }
      // variants grow in length: short < standard < detailed
      expect(scripts[0].script.length).toBeLessThan(scripts[2].script.length);
    }
  });

  it("never invents crowd control effects", () => {
    for (const id of ["hero-breakdown", "skill-combo-mastery"]) {
      for (const item of buildReadyScripts(id, arli)) {
        expect(item.script).not.toContain("Stun");
      }
    }
  });

  it("returns empty for unknown templates", () => {
    expect(buildReadyScripts("nope", arli)).toEqual([]);
  });
});
