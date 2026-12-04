import { describe, expect, it } from "vitest";
import { extractGeminiAudioBase64, isValidGeminiWavBase64 } from "./voiceover-audio";

const validWav = "UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA=";

describe("Gemini TTS audio response validation", () => {
  it("extracts audio from the last model output step", () => {
    const result = extractGeminiAudioBase64({
      steps: [
        { type: "model_output", content: [{ type: "audio", data: validWav }] },
        { type: "tool_output", content: [{ type: "audio", data: validWav }] },
      ],
    });
    expect(result).toBe(validWav);
  });

  it("returns null when there is no valid model WAV audio", () => {
    expect(extractGeminiAudioBase64(null)).toBeNull();
    expect(extractGeminiAudioBase64({ steps: [] })).toBeNull();
    expect(extractGeminiAudioBase64({ steps: [{ type: "model_output", content: [{ type: "text", data: validWav }] }] })).toBeNull();
    expect(extractGeminiAudioBase64({ steps: [{ type: "model_output", content: [{ type: "audio", data: "not-base64!!" }] }] })).toBeNull();
  });

  it("rejects malformed base64, non-WAV audio, and oversized data", () => {
    expect(isValidGeminiWavBase64(validWav)).toBe(true);
    expect(isValidGeminiWavBase64("not-base64!!")).toBe(false);
    expect(isValidGeminiWavBase64("QUJDREVGR0hJSktMTU5PUA==")).toBe(false);
    expect(isValidGeminiWavBase64("UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA")).toBe(false);
    expect(isValidGeminiWavBase64("A".repeat(20_000_004))).toBe(false);
  });
});
