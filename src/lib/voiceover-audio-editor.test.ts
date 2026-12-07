import { describe, expect, it } from "vitest";
import { getVoiceoverWaveform, processVoiceoverWav, splitVoiceoverWav } from "./voiceover-audio-editor";

function makePcmWav(durationSeconds: number, sampleRate = 24_000): Blob {
  const frames = durationSeconds * sampleRate;
  const dataBytes = frames * 2;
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
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, dataBytes, true);
  const samples = new Int16Array(frames);
  samples.fill(12_000);
  return new Blob([header, samples.buffer], { type: "audio/wav" });
}

async function readMonoSamples(blob: Blob): Promise<Int16Array> {
  const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(reader.result);
      else reject(new Error("Could not read the test WAV output."));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the test WAV output."));
    reader.readAsArrayBuffer(blob.slice(44));
  });
  return new Int16Array(bytes);
}

describe("browser chunked WAV processing", () => {
  it("processes audio across 30-second chunk boundaries and exports one WAV file", async () => {
    const source = makePcmWav(61);
    const output = await processVoiceoverWav(source, {
      trimStartSeconds: 0,
      trimEndSeconds: 61,
      fadeInSeconds: 0,
      fadeOutSeconds: 0,
      gainDb: 0,
    });
    expect(output.type).toBe("audio/wav");
    expect(output.size).toBe(source.size);
    const samples = await readMonoSamples(output);
    expect(samples.length).toBe(61 * 24_000);
    expect(samples[0]).toBe(12_000);
    expect(samples[samples.length - 1]).toBe(12_000);
  });

  it("applies trim, fade, and gain while preserving a single WAV output", async () => {
    const output = await processVoiceoverWav(makePcmWav(2), {
      trimStartSeconds: 0.5,
      trimEndSeconds: 1.5,
      fadeInSeconds: 0.25,
      fadeOutSeconds: 0.25,
      gainDb: 6,
    });
    expect(output.size).toBe(44 + 24_000 * 2);
    const samples = await readMonoSamples(output);
    expect(samples[0]).toBe(0);
    expect(samples[Math.floor(0.5 * 24_000)]).toBeGreaterThan(12_000);
    expect(samples[samples.length - 1]).toBe(0);
  });

  it("splits a WAV into two independently valid WAV files", async () => {
    const [first, second] = await splitVoiceoverWav(makePcmWav(4), 1.5);
    expect(first.type).toBe("audio/wav");
    expect(second.type).toBe("audio/wav");
    expect(first.size).toBe(44 + 1.5 * 24_000 * 2);
    expect(second.size).toBe(44 + 2.5 * 24_000 * 2);
    expect((await readMonoSamples(first)).length).toBe(1.5 * 24_000);
    expect((await readMonoSamples(second)).length).toBe(2.5 * 24_000);
  });

  it("builds a waveform for a five-minute WAV without decoding the whole file into AudioBuffer", async () => {
    const waveform = await getVoiceoverWaveform(makePcmWav(300));
    expect(waveform).toHaveLength(72);
    expect(waveform.every((peak) => peak > 0.99 && peak <= 1)).toBe(true);
  });

  it("rejects malformed WAV files", async () => {
    await expect(getVoiceoverWaveform(new Blob([new Uint8Array(44)], { type: "audio/wav" }))).rejects.toThrow(/RIFF header/);
  });
});
