import { describe, expect, it } from "vitest";
import { extractGeminiAudioBase64, isValidGeminiWavBase64 } from "./voiceover-audio";

const validWav = "UklGRiYAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YQIAAAAAAA==";

describe("Gemini TTS WAV response validation", () => {
  it("extracts audio from the last model output step", () => {
    expect(extractGeminiAudioBase64({
      steps: [
        { type: "model_output", content: [{ type: "audio", data: validWav }] },
        { type: "tool_output", content: [{ type: "audio", data: validWav }] },
      ],
    })).toBe(validWav);
  });

  it("ignores non-audio and malformed model output", () => {
    expect(extractGeminiAudioBase64(null)).toBeNull();
    expect(extractGeminiAudioBase64({ steps: [] })).toBeNull();
    expect(extractGeminiAudioBase64({ steps: [{ type: "model_output", content: [{ type: "text", data: validWav }] }] })).toBeNull();
    expect(extractGeminiAudioBase64({ steps: [{ type: "model_output", content: [{ type: "audio", data: "not-base64!!" }] }] })).toBeNull();
  });

  it("accepts a valid RIFF/WAVE payload and rejects invalid data", () => {
    expect(isValidGeminiWavBase64(validWav)).toBe(true);
    expect(isValidGeminiWavBase64("not-base64!!")).toBe(false);
    expect(isValidGeminiWavBase64("QUJDREVGR0hJSktMTU5PUA==")).toBe(false);
    expect(isValidGeminiWavBase64("UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA=")).toBe(false);
    expect(isValidGeminiWavBase64("UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA")).toBe(false);
    expect(isValidGeminiWavBase64("A".repeat(20_000_004))).toBe(false);
  });
});
