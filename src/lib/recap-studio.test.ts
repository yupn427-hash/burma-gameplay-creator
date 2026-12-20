import { describe, expect, it } from "vitest";
import {
  advanceTapSyncCue,
  estimateRecapTeleprompterSeconds,
  parseRecapBeats,
  RECAP_GENRE_TEMPLATES,
  RECAP_SUBTITLE_PRESETS,
  RECAP_VOICE_PRESETS,
  serializeRecapBeats,
  splitRecapCaptionSegments,
} from "./recap-studio";

describe("recap-studio helpers", () => {
  it("parses and serializes 4 recap beats cleanly", () => {
    const firstTemplate = RECAP_GENRE_TEMPLATES[0];
    expect(firstTemplate).toBeDefined();
    if (!firstTemplate) return;
    const template = firstTemplate.beatsMy;
    const combined = serializeRecapBeats(template);
    expect(combined.split(/\n\n/)).toHaveLength(4);
    expect(parseRecapBeats(combined)).toEqual(template);
  });

  it("calculates teleprompter seconds with speed clamp", () => {
    expect(estimateRecapTeleprompterSeconds(60, 1.2)).toBe(50);
    expect(estimateRecapTeleprompterSeconds(0, 1.2)).toBe(0);
    expect(estimateRecapTeleprompterSeconds(60, 10)).toBe(30);
  });

  it("advances tap-to-sync timing cleanly across cues", () => {
    const initial = [
      { start: 0, end: 3, text: "Hook line" },
      { start: 3.1, end: 6, text: "Setup line" },
      { start: 6.1, end: 9, text: "Climax line" },
    ];
    const step1 = advanceTapSyncCue(initial, 0, 2.4);
    expect(step1.nextIndex).toBe(1);
    expect(step1.segments[0]?.end).toBe(2.4);
    expect(step1.segments[1]?.start).toBe(2.4);

    const step2 = advanceTapSyncCue(step1.segments, 1, 7.2);
    expect(step2.nextIndex).toBe(2);
    expect(step2.segments[1]?.end).toBe(7.2);
    expect(step2.segments[2]?.start).toBe(7.2);
    expect(step2.segments[2]?.end).toBe(9);
  });

  it("splits long captions into snappy recap cues while preserving timeline bounds", () => {
    const segments = [
      {
        start: 1,
        end: 7,
        text: "This is a much longer recap line that should automatically split into punchy short subtitles for mobile viewers.",
      },
    ];
    const split = splitRecapCaptionSegments(segments, 36);
    expect(split.length).toBeGreaterThan(1);
    expect(split[0]?.start).toBe(1);
    expect(split.at(-1)?.end).toBe(7);
    expect(split.every((cue, idx) => idx === 0 || cue.start >= (split[idx - 1]?.end ?? 0))).toBe(true);
  });

  it("exposes valid voice and subtitle presets", () => {
    expect(RECAP_VOICE_PRESETS.length).toBeGreaterThanOrEqual(4);
    expect(RECAP_SUBTITLE_PRESETS.some((preset) => preset.id === "recap-yellow")).toBe(true);
  });
});
