import { describe, expect, it } from "vitest";
import { buildScriptCaptionSegments, getWavDurationSeconds } from "@/lib/script-captions";

describe("buildScriptCaptionSegments", () => {
  it("creates ordered timed captions for Burmese sentences without any AI service", () => {
    const result = buildScriptCaptionSegments("မင်္ဂလာပါ။ ဒီနေ့ Gameplay ကြည့်ကြရအောင်။", 8, "my");
    expect(result.length).toBeGreaterThan(1);
    expect(result[0].start).toBe(0);
    expect(result.at(-1)?.end).toBe(8);
    expect(result.every((item) => item.end > item.start && item.text.length > 0)).toBe(true);
  });

  it("splits long text into readable lines and keeps all captions within the audio duration", () => {
    const script = "This is a very long English sentence that should be split into multiple readable subtitle lines because it exceeds the maximum line width.";
    const result = buildScriptCaptionSegments(script, 12, "en");
    expect(result.length).toBeGreaterThan(1);
    expect(result[0].start).toBe(0);
    expect(result.at(-1)?.end).toBe(12);
    expect(result.every((item, index) => index === 0 || item.start >= result[index - 1].end)).toBe(true);
  });

  it("returns no captions for empty scripts or invalid durations", () => {
    expect(buildScriptCaptionSegments("", 10, "my")).toEqual([]);
    expect(buildScriptCaptionSegments("စာသား", 0, "my")).toEqual([]);
    expect(buildScriptCaptionSegments("စာသား", Number.NaN, "my")).toEqual([]);
  });

  it("reads PCM WAV duration from the RIFF header", () => {
    const buffer = new ArrayBuffer(44);
    const bytes = new Uint8Array(buffer);
    bytes.set([82, 73, 70, 70], 0);
    bytes.set([87, 65, 86, 69], 8);
    const view = new DataView(buffer);
    view.setUint32(28, 32000, true);
    view.setUint32(40, 64000, true);
    expect(getWavDurationSeconds(buffer)).toBe(2);
  });

  it("rejects invalid WAV headers", () => {
    expect(() => getWavDurationSeconds(new ArrayBuffer(44))).toThrow("RIFF/WAVE");
  });
});
