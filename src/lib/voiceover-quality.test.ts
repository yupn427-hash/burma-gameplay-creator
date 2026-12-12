import { describe, expect, it } from "vitest";
import { analyzeVoiceoverScript, analyzeVoiceoverWavQuality } from "./voiceover-quality";

function makePcmWav(samples: Int16Array, sampleRate = 16_000, channels = 1): Blob {
  const blockAlign = channels * 2;
  const dataBytes = samples.length * 2;
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const writeText = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
  };
  writeText(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, dataBytes, true);
  return new Blob([header, samples.slice().buffer as ArrayBuffer], { type: "audio/wav" });
}

describe("Voice Over deterministic quality analysis", () => {
  it("detects Burmese-only scripts with unexpected heavy English content without rewriting them", () => {
    const result = analyzeVoiceoverScript(
      "ဒီနေ့ gameplay team fight objective rotation control damage combo positioning strategy engage.",
      "my",
    );
    expect(result.checks.some((check) => check.id === "language-mismatch-my")).toBe(true);
    expect(result.estimatedCharacters).toBeGreaterThan(0);
  });

  it("does not flag a natural Burmese-English mixed script when both languages are present", () => {
    const result = analyzeVoiceoverScript(
      "ဒီနေ့ Team Fight မှာ Positioning ကို သေချာထိန်းပြီး Victory ရယူမယ်။",
      "mixed",
    );
    expect(result.checks.some((check) => check.id === "mixed-language-content")).toBe(false);
  });

  it("detects digital clipping and low-level one-second windows", async () => {
    const samples = new Int16Array(32_000);
    samples.fill(32_767, 0, 16_000);
    samples.fill(0, 16_000);
    const result = await analyzeVoiceoverWavQuality(makePcmWav(samples));
    expect(result.clippedSamples).toBe(16_000);
    expect(result.silentWindows).toBe(1);
    expect(result.findings.map((finding) => finding.id)).toEqual(
      expect.arrayContaining(["clipping", "silence"]),
    );
  });

  it("returns measured signal metrics for clean audio", async () => {
    const samples = new Int16Array(16_000);
    samples.fill(12_000);
    const result = await analyzeVoiceoverWavQuality(makePcmWav(samples));
    expect(result.durationSeconds).toBe(1);
    expect(result.sampleRate).toBe(16_000);
    expect(result.channels).toBe(1);
    expect(result.clippedSamples).toBe(0);
    expect(result.silentWindows).toBe(0);
    expect(result.findings).toEqual([]);
  });

  it("rejects malformed WAV data instead of reporting a false pass", async () => {
    await expect(analyzeVoiceoverWavQuality(new Blob([new Uint8Array(44)], { type: "audio/wav" })))
      .rejects.toThrow(/RIFF header/);
  });
});
