import { describe, expect, it } from "vitest";
import { extractGeminiAudioBase64, isValidGeminiPcmBase64, pcmBase64ToWavBytes } from "./voiceover-audio";

const validPcm = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

describe("Gemini TTS PCM audio handling", () => {
  it("extracts audio from the last model output step", () => {
    expect(extractGeminiAudioBase64({
      steps: [
        { type: "model_output", content: [{ type: "audio", data: validPcm }] },
        { type: "tool_output", content: [{ type: "audio", data: validPcm }] },
      ],
    })).toBe(validPcm);
  });

  it("ignores non-audio and malformed model output", () => {
    expect(extractGeminiAudioBase64(null)).toBeNull();
    expect(extractGeminiAudioBase64({ steps: [] })).toBeNull();
    expect(extractGeminiAudioBase64({ steps: [{ type: "model_output", content: [{ type: "text", data: validPcm }] }] })).toBeNull();
    expect(extractGeminiAudioBase64({ steps: [{ type: "model_output", content: [{ type: "audio", data: "not-base64!!" }] }] })).toBeNull();
  });

  it("rejects invalid or oversized PCM base64", () => {
    expect(isValidGeminiPcmBase64(validPcm)).toBe(true);
    expect(isValidGeminiPcmBase64("not-base64!!")).toBe(false);
    expect(isValidGeminiPcmBase64("AAAAA")).toBe(false);
    expect(isValidGeminiPcmBase64("A".repeat(20_000_004))).toBe(false);
  });

  it("wraps PCM in a valid mono 24 kHz 16-bit WAV container", () => {
    const wav = pcmBase64ToWavBytes(validPcm);
    const view = new DataView(wav);
    const readText = (offset: number, length: number) =>
      String.fromCharCode(...new Uint8Array(wav, offset, length));
    expect(readText(0, 4)).toBe("RIFF");
    expect(readText(8, 4)).toBe("WAVE");
    expect(readText(12, 4)).toBe("fmt ");
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(24_000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(readText(36, 4)).toBe("data");
    expect(view.getUint32(40, true)).toBe(32);
    expect(wav.byteLength).toBe(76);
  });

  it("rejects odd-sized PCM data", () => {
    expect(() => pcmBase64ToWavBytes("AAAAAA==")).toThrow("complete 16-bit samples");
  });
});
