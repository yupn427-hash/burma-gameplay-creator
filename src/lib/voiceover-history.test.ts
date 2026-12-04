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
  language: "my", voice: "Kore", style: "energetic gaming narrator", updatedAt: 100,
});

describe("Voice Over local project history", () => {
  it("handles missing, malformed, and non-array storage", () => {
    expect(parseVoiceoverHistory(null)).toEqual([]);
    expect(parseVoiceoverHistory("{broken")).toEqual([]);
    expect(parseVoiceoverHistory(JSON.stringify({ id: "x" }))).toEqual([]);
  });

  it("filters invalid records and keeps only supported fields", () => {
    expect(parseVoiceoverHistory(JSON.stringify([makeProject("ok"), { id: "bad" }]))).toEqual([makeProject("ok")]);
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
