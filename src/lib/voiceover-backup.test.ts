import { describe, expect, it } from "vitest";
import { buildVoiceoverBackup, parseVoiceoverBackup } from "./voiceover-backup";

const project = {
  id: "p1", title: "Arli", prompt: "", script: "Script", language: "en" as const,
  voice: "Kore", style: "energetic gaming narrator", scriptLength: "standard" as const, updatedAt: 1,
};

describe("voiceover backup", () => {
  it("round-trips projects and dictionary", () => {
    const backup = buildVoiceoverBackup([project], "Arli => အာလီ");
    expect(parseVoiceoverBackup(JSON.stringify(backup))).toMatchObject({ projects: [project], pronunciationDictionary: "Arli => အာလီ" });
  });
  it("rejects wrong type, broken JSON and invalid projects", () => {
    expect(parseVoiceoverBackup("{broken")).toBeNull();
    expect(parseVoiceoverBackup(JSON.stringify({ type: "other", version: 1, projects: [], pronunciationDictionary: "" }))).toBeNull();
    expect(parseVoiceoverBackup(JSON.stringify({ type: "burma-gameplay-voiceover-backup", version: 1, projects: [{ id: "x" }], pronunciationDictionary: "" }))).toBeNull();
  });
});
