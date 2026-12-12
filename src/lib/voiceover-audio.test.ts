import { describe, expect, it } from "vitest";
import { BoundedBodyError, buildGeminiTtsRequest, extractGeminiAudioBase64, extractGeminiAudioBytes, isValidGeminiWavBase64, readBoundedText } from "./voiceover-audio";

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

function makeFiveMinuteWav(): string {
  const dataBytes = 24_000 * 2 * 60 * 5;
  const bytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(bytes.buffer);
  const writeText = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) bytes[offset + index] = value.charCodeAt(index);
  };

  writeText(0, "RIFF");
  view.setUint32(4, bytes.length - 8, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 24_000, true);
  view.setUint32(28, 48_000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, dataBytes, true);

  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
  }
  return btoa(binary);
}

describe("Gemini TTS WAV response validation", () => {
  it("builds the documented single-speaker Gemini 3.8 TTS request", () => {
    const request = buildGeminiTtsRequest("မင်္ဂလာပါ", "Kore", "clear and energetic");
    expect(request.contents[0].parts[0].text).toBe("မင်္ဂလာပါ");
    expect(request.contents[0].parts[0].speechMetadata).toEqual({ style: "clear and energetic" });
    expect(request.generationConfig.responseModalities).toEqual(["AUDIO"]);
    expect(request.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe("Kore");
  });

  it("reports base64 decode and WAV validation timings without exposing audio content", () => {
    const measurements: Array<{ stage: string; durationMs: number; valid: boolean; base64Length: number; audioBytes?: number }> = [];
    const bytes = extractGeminiAudioBytes(
      { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: validWav } }] } }] },
      (measurement) => measurements.push(measurement),
    );

    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(measurements.map((measurement) => measurement.stage)).toEqual([
      "base64-validation",
      "base64-decode",
      "wav-validation",
    ]);
    expect(measurements.every((measurement) => Number.isFinite(measurement.durationMs) && measurement.durationMs >= 0)).toBe(true);
    expect(measurements.every((measurement) => measurement.valid)).toBe(true);
    expect(measurements[0].base64Length).toBe(validWav.length);
    expect(measurements[2].audioBytes).toBe(bytes?.byteLength);
  });

  it("extracts validated WAV bytes without returning base64 to the client", () => {
    const bytes = extractGeminiAudioBytes({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: validWav } }] } }] });
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes?.length).toBeGreaterThanOrEqual(44);
    expect(extractGeminiAudioBytes({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: "bad" } }] } }] })).toBeNull();
  });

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

  it("returns null for malformed GenerateContent payloads and non-audio parts", () => {
    expect(extractGeminiAudioBase64(null)).toBeNull();
    expect(extractGeminiAudioBase64({ candidates: [] })).toBeNull();
    expect(extractGeminiAudioBase64({ candidates: [{ content: { parts: [{ text: "transcript only" }] } }] })).toBeNull();
    expect(extractGeminiAudioBase64({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: "not-base64!!" } }] } }] })).toBeNull();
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

  it("accepts a five-minute 24 kHz mono PCM WAV above the former limit", () => {
    const wav = makeFiveMinuteWav();
    expect(isValidGeminiWavBase64(wav)).toBe(true);
    expect(isValidGeminiWavBase64(`${wav.slice(0, 1_000_000)}!${wav.slice(1_000_001)}`)).toBe(false);
  });

  it("rejects invalid, truncated, empty, unsupported, or oversized audio", () => {
    expect(isValidGeminiWavBase64("not-base64!!")).toBe(false);
    expect(isValidGeminiWavBase64("UklGRiQAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YQIAAAAAA===")).toBe(false);
    expect(isValidGeminiWavBase64("UklGRiQAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YQIAAAAA= A")).toBe(false);
    expect(isValidGeminiWavBase64("QUJDREVGR0hJSktMTU5PUA==")).toBe(false);
    expect(isValidGeminiWavBase64("UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA=")).toBe(false);
    expect(isValidGeminiWavBase64("UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA")).toBe(false);
    expect(isValidGeminiWavBase64(makeWav([{ id: "fmt ", data: fmtChunk }, { id: "data", data: new Uint8Array() }]))).toBe(false);
    expect(isValidGeminiWavBase64("A".repeat(24_000_004))).toBe(false);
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
