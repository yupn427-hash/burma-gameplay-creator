import { describe, expect, it } from "vitest";
import {
  encodeMono16kWav,
  MAX_WAV_CHUNK_BYTES,
  mergeChunkSegments,
  mixAndResampleTo16kMono,
  offsetTranscriptSegments,
  planAudioChunks,
  sliceDecodedAudioToChunks,
  SUBTITLE_CHUNK_SECONDS,
  SUBTITLE_SAMPLE_RATE,
} from "./subtitle-audio-extractor";

describe("subtitle-audio-extractor", () => {
  it("plans clean 150-second chunks for a 10-minute (600s) video", () => {
    const plans = planAudioChunks(600, SUBTITLE_CHUNK_SECONDS);
    expect(plans).toEqual([
      { index: 0, total: 4, startSec: 0, endSec: 150 },
      { index: 1, total: 4, startSec: 150, endSec: 300 },
      { index: 2, total: 4, startSec: 300, endSec: 450 },
      { index: 3, total: 4, startSec: 450, endSec: 600 },
    ]);
  });

  it("handles irregular durations like 615s and invalid zero durations", () => {
    expect(planAudioChunks(0)).toEqual([]);
    const plans = planAudioChunks(615, 150);
    expect(plans).toHaveLength(5);
    expect(plans[4]).toEqual({ index: 4, total: 5, startSec: 600, endSec: 615 });
  });

  it("downmixes stereo 48kHz audio to 16kHz mono and stays far under 24 MB per chunk", () => {
    const sampleRate = 48_000;
    const seconds = 2;
    const left = new Float32Array(sampleRate * seconds).fill(0.4);
    const right = new Float32Array(sampleRate * seconds).fill(-0.2);
    const mono = mixAndResampleTo16kMono([left, right], sampleRate, SUBTITLE_SAMPLE_RATE);

    expect(mono.length).toBe(32_000);
    expect(mono[0]).toBeCloseTo(0.1, 4);

    const wav = encodeMono16kWav(mono, SUBTITLE_SAMPLE_RATE);
    expect(wav.type).toBe("audio/wav");
    expect(wav.size).toBe(44 + 32_000 * 2);
    expect(wav.size).toBeLessThan(MAX_WAV_CHUNK_BYTES);
  });

  it("slices decoded channels into <= 24 MB WAV chunks with accurate start/end offsets", () => {
    const sampleRate = 16_000;
    const totalSeconds = 320; // > 2 chunks at 150s
    const mono = new Float32Array(sampleRate * totalSeconds);
    for (let i = 0; i < mono.length; i += 1) {
      mono[i] = Math.sin(i * 0.05) * 0.25;
    }

    const chunks = sliceDecodedAudioToChunks([mono], sampleRate, 150);
    expect(chunks).toHaveLength(3);
    expect(chunks[0]?.startSec).toBe(0);
    expect(chunks[0]?.endSec).toBe(150);
    expect(chunks[1]?.startSec).toBe(150);
    expect(chunks[1]?.endSec).toBe(300);
    expect(chunks[2]?.startSec).toBe(300);
    expect(chunks[2]?.endSec).toBe(320);
    for (const chunk of chunks) {
      expect(chunk.blob.size).toBeLessThan(MAX_WAV_CHUNK_BYTES);
    }
  });

  it("offsets and merges multi-chunk transcript segments without backwards timestamps", () => {
    const chunk0 = offsetTranscriptSegments(
      [
        { start: 0.5, end: 3.2, text: "First line" },
        { start: 148, end: 151.5, text: "End of chunk 1" },
      ],
      0,
      150,
    );
    const chunk1 = offsetTranscriptSegments(
      [
        { start: 0.4, end: 4.1, text: "Start of chunk 2" },
        { start: 5.0, end: 8.5, text: "Next line" },
      ],
      150,
      300,
    );

    const merged = mergeChunkSegments(chunk0, chunk1);
    expect(merged).toHaveLength(4);
    expect(merged[1]).toEqual({ start: 148, end: 150.4, text: "End of chunk 1" });
    expect(merged[2]).toEqual({ start: 150.4, end: 154.1, text: "Start of chunk 2" });
    expect(merged[3]).toEqual({ start: 155, end: 158.5, text: "Next line" });
  });
});
