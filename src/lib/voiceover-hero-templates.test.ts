import { describe, expect, it } from "vitest";
import {
  buildVoiceoverHeroPrompt,
  getVoiceoverHeroOptions,
  getVoiceoverHeroTemplates,
  resolveVoiceoverHeroName,
} from "./voiceover-hero-templates";

describe("Voice Over Hero templates", () => {
  it("offers five distinct template topics for a selected hero", () => {
    const templates = getVoiceoverHeroTemplates("Xiao Qiao");

    expect(templates).toHaveLength(5);
    expect(new Set(templates.map((template) => template.id)).size).toBe(5);
    expect(new Set(templates.map((template) => template.focus)).size).toBe(5);
  });

  it("lists verified Honor of Kings Global hero names for search", () => {
    const options = getVoiceoverHeroOptions();

    expect(options.length).toBeGreaterThan(20);
    expect(options).toContain("Xiao Qiao");
    expect(options).not.toContain("Ying Zheng");
  });

  it("resolves known aliases and preserves manually entered hero names", () => {
    expect(resolveVoiceoverHeroName("  Xiao Qiao  ")).toBe("Xiao Qiao");
    expect(resolveVoiceoverHeroName("A newly released hero")).toBe("A newly released hero");
    expect(resolveVoiceoverHeroName(" ")).toBe("");
  });

  it("builds a five-minute HoK Global prompt with topic-specific accuracy rules", () => {
    const prompt = buildVoiceoverHeroPrompt("Xiao Qiao", "skill-combo-mastery");

    expect(prompt).toContain("Honor of Kings Global");
    expect(prompt).toContain("Hero: Xiao Qiao.");
    expect(prompt).toContain("Skill & Combo Mastery");
    expect(prompt).toContain("approximately five-minute");
    expect(prompt).toContain("Never invent abilities");
    expect(prompt).toContain("Return narration only");
    expect(prompt).toContain("NEVER translate, transliterate, respell, or replace game-specific terminology");
    expect(prompt).toContain("Skill 1");
    expect(prompt).toContain("Damage");
  });

  it("uses a newly generated hero-specific focus brief instead of the static default", () => {
    const generatedFocus = "Create a fresh coaching story about this hero's decision-making under pressure. Use a different narrative arc and avoid generic repeated phrasing.";
    const prompt = buildVoiceoverHeroPrompt("Xiao Qiao", "hero-prompt-2", generatedFocus, "Rotation & Objective Control");
    expect(prompt).toContain(generatedFocus);
    expect(prompt).toContain("Topic: Rotation & Objective Control.");
    expect(prompt).not.toContain("Build a complete beginner-to-intermediate hero guide");
  });

  it("rejects an empty hero or an unknown template id", () => {
    expect(() => buildVoiceoverHeroPrompt("", "hero-breakdown")).toThrow();
    expect(() => buildVoiceoverHeroPrompt("Xiao Qiao", "unknown" as never)).toThrow();
  });
});
