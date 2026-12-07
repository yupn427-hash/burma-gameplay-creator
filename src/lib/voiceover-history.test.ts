import { describe, expect, it } from "vitest";
import {
  MAX_VOICEOVER_PROJECTS,
  parseVoiceoverHistory,
  removeVoiceoverProject,
  upsertVoiceoverProject,
  type VoiceoverProject,
} from "./voiceover-history";

const makeProject = (id: string): VoiceoverProject => ({
  id, title: `Project ${id}`, prompt: "Gaming narration", script: "မြန်မာစာသား",
  language: "my", voice: "Kore", style: "energetic gaming narrator",
  scriptLength: "standard", updatedAt: 100,
});

describe("Voice Over local project history", () => {
  it("handles missing, malformed, and non-array storage", () => {
    expect(parseVoiceoverHistory(null)).toEqual([]);
    expect(parseVoiceoverHistory("{broken")).toEqual([]);
    expect(parseVoiceoverHistory(JSON.stringify({ id: "x" }))).toEqual([]);
  });

  it("filters invalid records and validates voice/style/length values", () => {
    expect(parseVoiceoverHistory(JSON.stringify([
      makeProject("ok"),
      { ...makeProject("bad-voice"), voice: "unknown" },
      { ...makeProject("bad-style"), style: "unknown" },
      { ...makeProject("bad-length"), scriptLength: "extreme" },
      { ...makeProject("bad-date"), updatedAt: -1 },
    ]))).toEqual([makeProject("ok")]);
  });

  it("persists the five-minute creator script length", () => {
    const project = { ...makeProject("five-minute"), scriptLength: "five-minute" as const };
    expect(parseVoiceoverHistory(JSON.stringify([project]))).toEqual([project]);
  });

  it("preserves custom delivery directions and accepts legacy projects without them", () => {
    const legacy = makeProject("legacy");
    const custom = { ...makeProject("custom"), customStyle: "Speak clearly and confidently at a fast pace." };
    expect(parseVoiceoverHistory(JSON.stringify([legacy, custom]))).toEqual([legacy, custom]);
  });

  it("persists pronunciation guidance and the expanded emotion presets", () => {
    const project = {
      ...makeProject("pronunciation"),
      style: "dramatic suspense gaming narrator",
      pronunciationGuide: "Xiao Qiao sounds like shyao chyao.",
    };
    expect(parseVoiceoverHistory(JSON.stringify([project]))).toEqual([project]);
  });

  it("rejects oversized pronunciation guidance", () => {
    const invalid = { ...makeProject("invalid-pronunciation"), pronunciationGuide: "x".repeat(81) };
    expect(parseVoiceoverHistory(JSON.stringify([invalid]))).toEqual([]);
  });

  it("rejects oversized custom delivery directions", () => {
    const invalid = { ...makeProject("invalid"), customStyle: "x".repeat(181) };
    expect(parseVoiceoverHistory(JSON.stringify([invalid]))).toEqual([]);
  });

  it("restores legacy projects with the standard script length", () => {
    const legacy = { ...makeProject("legacy") } as Partial<VoiceoverProject>;
    delete legacy.scriptLength;
    expect(parseVoiceoverHistory(JSON.stringify([legacy]))[0].scriptLength).toBe("standard");
  });

  it("restores scripts up to the Voice Over editor limit", () => {
    const longScript = "က".repeat(20000);
    const parsed = parseVoiceoverHistory(JSON.stringify([{ ...makeProject("long"), script: longScript }]));
    expect(parsed).toHaveLength(1);
    expect(parsed[0].script).toHaveLength(20000);
  });

  it("moves updated projects to the front without duplicates", () => {
    const result = upsertVoiceoverProject([makeProject("a"), makeProject("b")], { ...makeProject("b"), title: "Updated" });
    expect(result.map((item) => item.id)).toEqual(["b", "a"]);
    expect(result[0].title).toBe("Updated");
  });

  it("limits the history and removes projects by id", () => {
    const projects = Array.from({ length: MAX_VOICEOVER_PROJECTS + 2 }, (_, index) => makeProject(String(index)));
    expect(upsertVoiceoverProject([], makeProject("new")).length).toBe(1);
    expect(parseVoiceoverHistory(JSON.stringify(projects))).toHaveLength(MAX_VOICEOVER_PROJECTS);
    expect(removeVoiceoverProject(projects, "1").some((item) => item.id === "1")).toBe(false);
  });
});
