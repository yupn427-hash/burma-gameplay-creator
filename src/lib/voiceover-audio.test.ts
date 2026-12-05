import { describe, expect, it } from "vitest";
import { BoundedBodyError, extractGeminiAudioBase64, isValidGeminiWavBase64, readBoundedText } from "./voiceover-audio";

const validWav = "UklGRiYAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YQIAAAAAAA==";

function makeWav(chunks: Array<{ id: string; data: Uint8Array }>): string {
  const size = 12 + chunks.reduce((total, chunk) => total + 8 + chunk.data.length + (chunk.data.length & 1), 0);
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  const writeText = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) bytes[offset + index] = value.charCodeAt(index);
  };
  writeText(0, "RIFF");
  view.setUint32(4, size - 8, true);
  writeText(8, "WAVE");
  let offset = 12;
  for (const chunk of chunks) {
    writeText(offset, chunk.id);
    view.setUint32(offset + 4, chunk.data.length, true);
    bytes.set(chunk.data, offset + 8);
    offset += 8 + chunk.data.length + (chunk.data.length & 1);
  }
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

const fmtChunk = (() => {
  const bytes = new Uint8Array(16);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, 1, true);
  view.setUint16(2, 1, true);
  view.setUint32(4, 24_000, true);
  view.setUint32(8, 48_000, true);
  view.setUint16(12, 2, true);
  view.setUint16(14, 16, true);
  return bytes;
})();
const sampleChunk = new Uint8Array([0, 0]);

describe("Gemini TTS WAV response validation", () => {
  it("extracts WAV audio from the last GenerateContent candidate and part", () => {
    expect(extractGeminiAudioBase64({
      candidates: [
        { content: { parts: [{ text: "first candidate" }, { inlineData: { mimeType: "audio/wav", data: validWav } }] } },
        { content: { parts: [{ inlineData: { mimeType: "audio/wav", data: validWav } }] } },
      ],
    })).toBe(validWav);
  });

  it("ignores malformed candidates and non-audio parts while searching backwards", () => {
    expect(extractGeminiAudioBase64({
      candidates: [
        null,
        { content: { parts: [{ text: "transcript only" }] } },
        { content: { parts: [{ inlineData: { mimeType: "audio/wav", data: "not-base64!!" } }] } },
        { content: { parts: [{ inlineData: { mimeType: "audio/wav", data: validWav } }] } },
      ],
    })).toBe(validWav);
  });

  it("ignores non-audio and malformed model output", () => {
    expect(extractGeminiAudioBase64(null)).toBeNull();
    expect(extractGeminiAudioBase64({ steps: [] })).toBeNull();
    expect(extractGeminiAudioBase64({ steps: [{ type: "model_output", content: [{ type: "text", data: validWav }] }] })).toBeNull();
    expect(extractGeminiAudioBase64({ steps: [{ type: "model_output", content: [{ type: "audio", data: "not-base64!!" }] }] })).toBeNull();
  });

  it("accepts valid WAV chunks in non-canonical order and with metadata chunks", () => {
    const wav = makeWav([
      { id: "JUNK", data: new Uint8Array([1, 2, 3, 4]) },
      { id: "data", data: sampleChunk },
      { id: "fmt ", data: fmtChunk },
    ]);
    expect(isValidGeminiWavBase64(validWav)).toBe(true);
    expect(isValidGeminiWavBase64(wav)).toBe(true);
  });

  it("rejects invalid, truncated, empty, unsupported, or oversized audio", () => {
    expect(isValidGeminiWavBase64("not-base64!!")).toBe(false);
    expect(isValidGeminiWavBase64("QUJDREVGR0hJSktMTU5PUA==")).toBe(false);
    expect(isValidGeminiWavBase64("UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA=")).toBe(false);
    expect(isValidGeminiWavBase64("UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA")).toBe(false);
    expect(isValidGeminiWavBase64(makeWav([{ id: "fmt ", data: fmtChunk }, { id: "data", data: new Uint8Array() }]))).toBe(false);
    expect(isValidGeminiWavBase64("A".repeat(16_000_004))).toBe(false);
  });

  it("reads streams within the byte limit and cancels oversized streams", async () => {
    const withinLimit = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new TextEncoder().encode("hello")); controller.close(); },
    });
    await expect(readBoundedText(withinLimit, 5)).resolves.toBe("hello");

    let cancelled = false;
    const oversized = new ReadableStream<Uint8Array>({
      pull(controller) { controller.enqueue(new Uint8Array(6)); },
      cancel() { cancelled = true; },
    });
    await expect(readBoundedText(oversized, 5)).rejects.toBeInstanceOf(BoundedBodyError);
    expect(cancelled).toBe(true);
  });
});
