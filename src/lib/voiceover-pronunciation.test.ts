import { describe, expect, it } from "vitest";
import {
  applyVoiceoverPronunciationDictionary,
  MAX_VOICEOVER_PRONUNCIATION_ENTRIES,
  parseVoiceoverPronunciationDictionary,
} from "./voiceover-pronunciation";

describe("Voice Over pronunciation dictionary", () => {
  it("parses reusable original-to-spoken entries and prioritizes longer phrases", () => {
    const result = parseVoiceoverPronunciationDictionary(
      "Qiao => Chyao\nXiao Qiao => Shyao Chyao\nShangguan => Shang-gwan",
    );

    expect(result.errors).toEqual([]);
    expect(result.entries.map((entry) => entry.source)).toEqual([
      "Xiao Qiao",
      "Shangguan",
      "Qiao",
    ]);
  });

  it("rejects malformed, duplicate, and oversized entries instead of silently ignoring them", () => {
    const result = parseVoiceoverPronunciationDictionary(
      "Shangguan => Shang-gwan\nshangguan => Shun-gwan\nmissing separator\n => empty",
    );

    expect(result.entries).toHaveLength(1);
    expect(result.errors).toEqual(expect.arrayContaining([
      expect.stringContaining("duplicate original text"),
      expect.stringContaining('use "original => spoken form"'),
      expect.stringContaining("original text must be"),
    ]));
    expect(parseVoiceoverPronunciationDictionary(
      Array.from({ length: MAX_VOICEOVER_PRONUNCIATION_ENTRIES + 1 }, (_, index) => `Hero${index} => Spoken${index}`).join("\n"),
    ).errors).toContain(`Dictionary supports at most ${MAX_VOICEOVER_PRONUNCIATION_ENTRIES} lines.`);
  });

  it("replaces complete terms case-insensitively without changing the source text", () => {
    const source = "SHANGGUAN and Xiao Qiao use Skill 1. Shangguang is not a match.";
    const parsed = parseVoiceoverPronunciationDictionary(
      "Shangguan => ရှန်ကွမ်\nXiao Qiao => ရှောင်ချောင်",
    );
    const result = applyVoiceoverPronunciationDictionary(source, parsed.entries);

    expect(result.text).toBe("ရှန်ကွမ် and ရှောင်ချောင် use Skill 1. Shangguang is not a match.");
    expect(result.replacements).toEqual([
      { source: "Shangguan", spoken: "ရှန်ကွမ်", count: 1 },
      { source: "Xiao Qiao", spoken: "ရှောင်ချောင်", count: 1 },
    ]);
    expect(source).toBe("SHANGGUAN and Xiao Qiao use Skill 1. Shangguang is not a match.");
  });

  it("does not cascade substitutions into replacement text", () => {
    const parsed = parseVoiceoverPronunciationDictionary(
      "Shangguan => Xiao Qiao\nXiao Qiao => spoken name",
    );

    expect(applyVoiceoverPronunciationDictionary("Shangguan", parsed.entries).text).toBe("Xiao Qiao");
  });

  it("returns the original text unchanged when no dictionary entries match", () => {
    const parsed = parseVoiceoverPronunciationDictionary("Shangguan => ရှန်ကွမ်");
    expect(applyVoiceoverPronunciationDictionary("Hello gamers", parsed.entries)).toEqual({
      text: "Hello gamers",
      replacements: [],
    });
  });
});
