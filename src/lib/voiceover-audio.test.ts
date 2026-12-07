import { describe, expect, it, vi } from "vitest";
import { buildVoiceoverMp3Bundle } from "./voiceover-mp3";
import { BoundedBodyError, buildGeminiTtsRequest, readBoundedText } from "./voiceover-audio";
import {
  assertVoiceoverWavPartsWithinLimit,
  MAX_VOICEOVER_WAV_BYTES,
  extractGeminiPcmBytes,
  splitVoiceoverScriptIntoThreeParts,
  waitForVoiceoverDelay,
  wrapGeminiPcmAsWav,
} from "./voiceover-audio-client";

describe("Gemini TTS Worker request helpers", () => {
  it("requests raw mono LINEAR16 audio from Gemini 3.8 Flash TTS", () => {
    const request = buildGeminiTtsRequest("မင်္ဂလာပါ", "Kore", "clear and energetic");
    expect(request.model).toBe("gemini-3.8-flash-tts");
    expect(request.input[0].content[0].text).toBe("မင်္ဂလာပါ");
    expect(request.input[0].content[0].annotations[0]).toEqual({
      type: "speech_metadata",
      style: "clear and energetic",
    });
    expect(request.generation_config.speech_config).toEqual([{ voice: "Kore" }]);
    expect(request.response_format).toEqual({
      type: "audio",
      mime_type: "audio/l16",
      sample_rate: 24_000,
    });
  });

  it("reads the small incoming request body within its byte limit", async () => {
    const withinLimit = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("hello"));
        controller.close();
      },
    });
    await expect(readBoundedText(withinLimit, 5)).resolves.toBe("hello");

    let cancelled = false;
    const oversized = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(6));
      },
      cancel() {
        cancelled = true;
      },
    });
    await expect(readBoundedText(oversized, 5)).rejects.toBeInstanceOf(BoundedBodyError);
    expect(cancelled).toBe(true);
  });
});

describe("Browser-side Gemini PCM processing", () => {
  it("decodes raw LINEAR16 Base64 and wraps it in a 24 kHz mono WAV header", async () => {
    const pcmBase64 = btoa(String.fromCharCode(0, 0, 1, 0, 255, 127, 0, 128));
    const payload = {
      steps: [{ type: "model_output", content: [{ type: "audio", data: pcmBase64 }] }],
    };
    const pcm = extractGeminiPcmBytes(payload);
    expect(Array.from(pcm)).toEqual([0, 0, 1, 0, 255, 127, 0, 128]);

    const wav = wrapGeminiPcmAsWav(pcm);
    expect(wav.type).toBe("audio/wav");
    const wavBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => reader.result instanceof ArrayBuffer ? resolve(reader.result) : reject(new Error("WAV FileReader returned no ArrayBuffer."));
      reader.onerror = () => reject(reader.error ?? new Error("Could not read the generated WAV."));
      reader.readAsArrayBuffer(wav);
    });
    const bytes = new Uint8Array(wavBuffer);
    const view = new DataView(bytes.buffer);
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe("RIFF");
    expect(String.fromCharCode(...bytes.slice(8, 12))).toBe("WAVE");
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(24_000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(8);
    expect(Array.from(bytes.slice(44))).toEqual(Array.from(pcm));
  });

  it("enforces the cumulative 24 MB PCM limit at each generated WAV part", () => {
    const wavWithPcmBytes = (pcmBytes: number): Blob => ({
      type: "audio/wav",
      size: 44 + pcmBytes,
    }) as Blob;

    expect(() => assertVoiceoverWavPartsWithinLimit([
      wavWithPcmBytes(8_000_000),
      wavWithPcmBytes(8_000_000),
      wavWithPcmBytes(8_000_000),
    ])).not.toThrow();

    expect(() => assertVoiceoverWavPartsWithinLimit([
      wavWithPcmBytes(MAX_VOICEOVER_WAV_BYTES - 2),
      wavWithPcmBytes(2),
    ])).not.toThrow();

    expect(() => assertVoiceoverWavPartsWithinLimit([
      wavWithPcmBytes(8_000_000),
      wavWithPcmBytes(8_000_000),
      wavWithPcmBytes(8_000_002),
    ])).toThrow(/combined WAV exceeds the 24 MB local processing limit/i);
  });

  it("rejects malformed, odd-length, or non-audio PCM responses", () => {
    expect(() => extractGeminiPcmBytes(null)).toThrow(/invalid PCM response/i);
    expect(() => extractGeminiPcmBytes({ steps: [] })).toThrow(/no audio steps/i);
    expect(() => extractGeminiPcmBytes({
      steps: [{ type: "model_output", content: [{ type: "audio", data: "not-base64!!" }] }],
    })).toThrow(/valid LINEAR16 PCM Base64/i);
    expect(() => wrapGeminiPcmAsWav(new Uint8Array([0]))).toThrow(/complete 16-bit samples/i);
  });

  it("splits a script into three balanced parts without dropping words", () => {
    const script = "Opening hook is ready။ Main gameplay explains the key choices။ The final team fight changes everything။";
    const parts = splitVoiceoverScriptIntoThreeParts(script);
    expect(parts).toHaveLength(3);
    expect(parts.every((part) => part.length > 0)).toBe(true);
    expect(parts.join(" ").replace(/\s+/g, " ")).toBe(script);
  });

  it("encodes three WAV parts and the combined WAV as real MP3 Blobs in the browser", async () => {
    const pcm = new Uint8Array(24_000 * 2);
    const wav = wrapGeminiPcmAsWav(pcm);
    const bundle = await buildVoiceoverMp3Bundle([wav, wav, wav]);

    expect(bundle.partMp3).toHaveLength(3);
    for (const part of bundle.partMp3) {
      expect(part.type).toBe("audio/mpeg");
      expect(part.size).toBeGreaterThan(0);
    }
    expect(bundle.completeMp3.type).toBe("audio/mpeg");
    expect(bundle.completeMp3.size).toBeGreaterThan(0);
    expect(bundle.combinedWav.type).toBe("audio/wav");
    expect(bundle.combinedWav.size).toBe(44 + pcm.byteLength * 3);
  });

  it("waits for the full 25-second TTS cooldown before resolving", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    let resolved = false;
    const waiting = waitForVoiceoverDelay(25_000, controller.signal).then(() => {
      resolved = true;
    });

    try {
      await vi.advanceTimersByTimeAsync(24_999);
      expect(resolved).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await waiting;
      expect(resolved).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("aborts a pending browser delay immediately", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const waiting = waitForVoiceoverDelay(25_000, controller.signal);
    controller.abort();
    await expect(waiting).rejects.toMatchObject({ name: "AbortError" });
    vi.useRealTimers();
  });
});
