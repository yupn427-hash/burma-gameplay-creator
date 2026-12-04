import { describe, expect, it } from "vitest";
import { extractGeminiAudioBase64, isValidGeminiAudioBase64 } from "./voiceover-audio";

describe("Gemini TTS audio response validation", () => {
  it("extracts audio from the last model output step", () => {
    const result = extractGeminiAudioBase64({
      steps: [
        { type: "model_output", content: [{ type: "audio", data: "QUJDREVGR0hJSktMTU5PUA==" }] },
        { type: "tool_output", content: [{ type: "audio", data: "QUJDREVGR0hJSktMTU5PUA==" }] },
      ],
    });
    expect(result).toBe("QUJDREVGR0hJSktMTU5PUA==");
  });

  it("returns null when there is no valid model audio", () => {
    expect(extractGeminiAudioBase64(null)).toBeNull();
    expect(extractGeminiAudioBase64({ steps: [] })).toBeNull();
    expect(extractGeminiAudioBase64({ steps: [{ type: "model_output", content: [{ type: "text", data: "QUJDREVGR0hJSktMTU5PUA==" }] }] })).toBeNull();
    expect(extractGeminiAudioBase64({ steps: [{ type: "model_output", content: [{ type: "audio", data: "not-base64!!" }] }] })).toBeNull();
  });

  it("rejects malformed, unpadded, and oversized base64", () => {
    expect(isValidGeminiAudioBase64("QUJDREVGR0hJSktMTU5PUA==")).toBe(true);
    expect(isValidGeminiAudioBase64("not-base64!!")).toBe(false);
    expect(isValidGeminiAudioBase64("QUJDREVGR0hJSktMTU5PUA")).toBe(false);
    expect(isValidGeminiAudioBase64("A".repeat(20_000_004))).toBe(false);
  });
});
