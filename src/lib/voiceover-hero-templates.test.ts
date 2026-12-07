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
    expect(prompt).toContain("Exact hero: Xiao Qiao");
    expect(prompt).toContain("Skill & Combo Mastery");
    expect(prompt).toContain("approximately five-minute");
    expect(prompt).toContain("Do not invent skills");
    expect(prompt).toContain("Return only the narration script");
  });

  it("rejects an empty hero or an unknown template id", () => {
    expect(() => buildVoiceoverHeroPrompt("", "hero-breakdown")).toThrow();
    expect(() => buildVoiceoverHeroPrompt("Xiao Qiao", "unknown" as never)).toThrow();
  });
});
