import { describe, expect, it } from "vitest";
import {
  estimateRecapTeleprompterSeconds,
  parseRecapBeats,
  RECAP_GENRE_TEMPLATES,
  RECAP_VOICE_PRESETS,
  serializeRecapBeats,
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





  it("exposes valid voice presets", () => {
    expect(RECAP_VOICE_PRESETS.length).toBeGreaterThanOrEqual(4);
  });

  it("normalizes duplicate trailing punctuation marks", () => {
    expect(cleanRecapCaption("ကောင်းတယ်!!")).toBe("ကောင်းတယ်!");
    expect(cleanRecapCaption("What happens next??")).toBe("What happens next?");
    expect(cleanRecapCaption("End of story...")).toBe("End of story.");
    expect(cleanRecapCaption("Normal text")).toBe("Normal text");
    expect(cleanRecapCaption("Single exclamation!")).toBe("Single exclamation!");
    expect(cleanRecapCaption("")).toBe("");
  });
});
