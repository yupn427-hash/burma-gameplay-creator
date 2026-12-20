import {
  ALL_FORMATS,
  AudioBufferSink,
  BlobSource,
  Input,
} from "mediabunny";
import type { ScriptCaptionSegment } from "./script-captions";

export const SUBTITLE_CHUNK_SECONDS = 150;
export const SUBTITLE_SAMPLE_RATE = 16_000;
export const MAX_TRANSCRIPTION_SECONDS = 720;
export const MAX_WAV_CHUNK_BYTES = 24 * 1024 * 1024;

export type AudioChunkPlan = {
  index: number;
  total: number;
  startSec: number;
  endSec: number;
};

export type ExtractedAudioChunk = AudioChunkPlan & {
  blob: Blob;
  durationSec: number;
};

export type AudioExtractionProgress = {
  phase: "inspecting" | "decoding" | "fallback";
  currentChunk: number;
  totalChunks: number;
  messageEn: string;
  messageMy: string;
};

export function planAudioChunks(
  durationSeconds: number,
  chunkSeconds = SUBTITLE_CHUNK_SECONDS,
): AudioChunkPlan[] {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return [];
  const safeChunk = Number.isFinite(chunkSeconds) && chunkSeconds >= 10 ? chunkSeconds : SUBTITLE_CHUNK_SECONDS;
  const total = Math.max(1, Math.ceil(durationSeconds / safeChunk));
  const plans: AudioChunkPlan[] = [];
  for (let index = 0; index < total; index += 1) {
    const startSec = Number((index * safeChunk).toFixed(3));
    const endSec = Number(Math.min(durationSeconds, (index + 1) * safeChunk).toFixed(3));
    if (endSec > startSec) {
      plans.push({ index, total, startSec, endSec });
    }
  }
  return plans;
}

export function mixAndResampleTo16kMono(
  channels: ReadonlyArray<Float32Array>,
  sourceSampleRate: number,
  targetSampleRate = SUBTITLE_SAMPLE_RATE,
): Float32Array {
  if (channels.length === 0 || !Number.isFinite(sourceSampleRate) || sourceSampleRate <= 0) {
    return new Float32Array(0);
  }
  const frameCount = Math.min(...channels.map((channel) => channel.length));
  if (frameCount <= 0) return new Float32Array(0);

  const mono = new Float32Array(frameCount);
  if (channels.length === 1) {
    mono.set(channels[0]!.subarray(0, frameCount));
  } else {
    const count = channels.length;
    for (let i = 0; i < frameCount; i += 1) {
      let sum = 0;
      for (let ch = 0; ch < count; ch += 1) {
        sum += channels[ch]![i] ?? 0;
      }
      mono[i] = sum / count;
    }
  }

  if (sourceSampleRate === targetSampleRate) {
    return mono;
  }

  const outputLength = Math.max(1, Math.round((frameCount * targetSampleRate) / sourceSampleRate));
  const output = new Float32Array(outputLength);
  if (outputLength === 1) {
    output[0] = mono[0] ?? 0;
    return output;
  }
  const ratio = (frameCount - 1) / (outputLength - 1);
  for (let index = 0; index < outputLength; index += 1) {
    const position = index * ratio;
    const left = Math.floor(position);
    const right = Math.min(frameCount - 1, left + 1);
    const fraction = position - left;
    const a = mono[left] ?? 0;
    const b = mono[right] ?? a;
    output[index] = a + (b - a) * fraction;
  }
  return output;
}

export function concatFloat32Arrays(parts: ReadonlyArray<Float32Array>): Float32Array {
  const totalLength = parts.reduce((sum, item) => sum + item.length, 0);
  const result = new Float32Array(totalLength);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

export function encodeMono16kWav(
  monoSamples: Float32Array,
  sampleRate = SUBTITLE_SAMPLE_RATE,
): Blob {
  const frameCount = monoSamples.length;
  if (frameCount < 1) {
    throw new Error("The extracted audio chunk is empty.");
  }
  const dataBytes = frameCount * 2;
  if (dataBytes + 44 > MAX_WAV_CHUNK_BYTES) {
    throw new Error("Audio chunk exceeds the 24 MB upload limit.");
  }

  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const writeText = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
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

  let byteOffset = 44;
  for (let i = 0; i < frameCount; i += 1) {
    const sample = Math.max(-1, Math.min(1, monoSamples[i] ?? 0));
    const int16 = sample < 0 ? Math.round(sample * 32768) : Math.round(sample * 32767);
    view.setInt16(byteOffset, Math.max(-32768, Math.min(32767, int16)), true);
    byteOffset += 2;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

export function sliceDecodedAudioToChunks(
  channels: ReadonlyArray<Float32Array>,
  sourceSampleRate: number,
  chunkSeconds = SUBTITLE_CHUNK_SECONDS,
): ExtractedAudioChunk[] {
  const mono16k = mixAndResampleTo16kMono(channels, sourceSampleRate, SUBTITLE_SAMPLE_RATE);
  if (mono16k.length === 0) return [];
  const totalDuration = mono16k.length / SUBTITLE_SAMPLE_RATE;
  const plans = planAudioChunks(totalDuration, chunkSeconds);
  const results: ExtractedAudioChunk[] = [];
  for (const plan of plans) {
    const startFrame = Math.max(0, Math.floor(plan.startSec * SUBTITLE_SAMPLE_RATE));
    const endFrame = Math.min(mono16k.length, Math.ceil(plan.endSec * SUBTITLE_SAMPLE_RATE));
    const slice = mono16k.subarray(startFrame, endFrame);
    if (slice.length < 160) continue;
    results.push({
      ...plan,
      durationSec: Number((slice.length / SUBTITLE_SAMPLE_RATE).toFixed(2)),
      blob: encodeMono16kWav(slice, SUBTITLE_SAMPLE_RATE),
    });
  }
  return results;
}

export function offsetTranscriptSegments(
  segments: ReadonlyArray<ScriptCaptionSegment>,
  chunkStartSec: number,
  chunkEndSec?: number,
): ScriptCaptionSegment[] {
  const offset = Number.isFinite(chunkStartSec) && chunkStartSec >= 0 ? chunkStartSec : 0;
  const maxEnd = Number.isFinite(chunkEndSec) && chunkEndSec !== undefined ? chunkEndSec + 1 : null;
  const cleaned: ScriptCaptionSegment[] = [];

  for (const item of segments) {
    const text = item.text.trim();
    if (!text) continue;
    const rawStart = Number.isFinite(item.start) ? Math.max(0, item.start) : 0;
    const rawEnd = Number.isFinite(item.end) ? Math.max(rawStart + 0.2, item.end) : rawStart + 2;
    const start = Number((offset + rawStart).toFixed(2));
    let end = Number((offset + rawEnd).toFixed(2));
    if (maxEnd !== null) {
      end = Number(Math.min(maxEnd, end).toFixed(2));
    }
    if (end <= start) {
      end = Number((start + 0.4).toFixed(2));
    }
    cleaned.push({ start, end, text });
  }

  return cleaned;
}

export function mergeChunkSegments(
  existing: ReadonlyArray<ScriptCaptionSegment>,
  incoming: ReadonlyArray<ScriptCaptionSegment>,
): ScriptCaptionSegment[] {
  const combined = [...existing, ...incoming]
    .map((item) => ({ ...item, text: item.text.trim() }))
    .filter((item) => item.text.length > 0 && item.end > item.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const normalized: ScriptCaptionSegment[] = [];
  for (const cue of combined) {
    const prev = normalized[normalized.length - 1];
    if (prev) {
      if (cue.start < prev.end) {
        if (cue.text === prev.text && Math.abs(cue.start - prev.start) < 0.5) {
          prev.end = Math.max(prev.end, cue.end);
          continue;
        }
        prev.end = Number(Math.max(prev.start + 0.2, cue.start).toFixed(2));
      }
    }
    normalized.push(cue);
  }
  return normalized.slice(0, 600);
}

function getChannelsFromAudioBuffer(buffer: AudioBuffer): Float32Array[] {
  const channels: Float32Array[] = [];
  const count = Math.max(1, Math.min(2, buffer.numberOfChannels));
  for (let ch = 0; ch < count; ch += 1) {
    channels.push(buffer.getChannelData(ch));
  }
  return channels;
}

export async function extractChunkedVideoAudio(
  file: File,
  onProgress?: (progress: AudioExtractionProgress) => void,
  signal?: AbortSignal,
): Promise<{ durationSeconds: number; chunks: ExtractedAudioChunk[] }> {
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  onProgress?.({
    phase: "inspecting",
    currentChunk: 0,
    totalChunks: 0,
    messageEn: "Inspecting audio track…",
    messageMy: "Video ထဲက အသံလမ်းကြောင်းကို စစ်ဆေးနေပါတယ်…",
  });

  const input = new Input({
    source: new BlobSource(file),
    formats: ALL_FORMATS,
  });

  try {
    const audioTrack = await input.getPrimaryAudioTrack();
    if (!audioTrack) {
      throw new Error("NO_AUDIO_TRACK");
    }

    const trackDuration = await audioTrack.computeDuration().catch(() => 0);
    const totalDuration = trackDuration > 0 ? trackDuration : await input.computeDuration().catch(() => 0);
    if (!Number.isFinite(totalDuration) || totalDuration <= 0) {
      throw new Error("DURATION_UNAVAILABLE");
    }
    if (totalDuration > MAX_TRANSCRIPTION_SECONDS) {
      throw new Error("TOO_LONG");
    }

    const canDecode = await audioTrack.canDecode().catch(() => false);
    if (!canDecode) {
      throw new Error("CODEC_UNSUPPORTED");
    }

    const plans = planAudioChunks(totalDuration, SUBTITLE_CHUNK_SECONDS);
    const sink = new AudioBufferSink(audioTrack);
    const chunks: ExtractedAudioChunk[] = [];

    for (const plan of plans) {
      if (signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      onProgress?.({
        phase: "decoding",
        currentChunk: plan.index + 1,
        totalChunks: plan.total,
        messageEn: `Preparing audio part ${plan.index + 1} of ${plan.total}…`,
        messageMy: `အသံအပိုင်း ${plan.index + 1}/${plan.total} ကို ထုတ်ယူနေပါတယ်…`,
      });

      const pieces: Float32Array[] = [];
      for await (const wrapped of sink.buffers(plan.startSec, plan.endSec)) {
        if (signal?.aborted) {
          throw new DOMException("Aborted", "AbortError");
        }
        const channels = getChannelsFromAudioBuffer(wrapped.buffer);
        const mono = mixAndResampleTo16kMono(channels, wrapped.buffer.sampleRate, SUBTITLE_SAMPLE_RATE);
        if (mono.length > 0) {
          pieces.push(mono);
        }
      }

      const mergedMono = concatFloat32Arrays(pieces);
      if (mergedMono.length >= 320) {
        chunks.push({
          ...plan,
          durationSec: Number((mergedMono.length / SUBTITLE_SAMPLE_RATE).toFixed(2)),
          blob: encodeMono16kWav(mergedMono, SUBTITLE_SAMPLE_RATE),
        });
      }
    }

    if (chunks.length === 0) {
      throw new Error("EMPTY_AUDIO");
    }

    return { durationSeconds: totalDuration, chunks };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    if (error instanceof Error && error.message === "NO_AUDIO_TRACK") {
      throw new Error("ဒီ Video မှာ အသံလမ်းကြောင်း (Audio track) မပါဝင်ပါ။");
    }
    if (error instanceof Error && error.message === "TOO_LONG") {
      throw new Error("Video ကြာချိန် ၁၂ မိနစ်ထက် ပိုရှည်နေပါတယ်။ ၁၀ မိနစ်ဝန်းကျင် Video ကို ရွေးပါ။");
    }

    // Fallback for browsers or containers where WebCodecs audio decoding fails on smaller files.
    const AudioContextCtor = typeof window !== "undefined"
      ? (window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
      : undefined;

    if (AudioContextCtor && file.size <= 180 * 1024 * 1024) {
      onProgress?.({
        phase: "fallback",
        currentChunk: 1,
        totalChunks: 1,
        messageEn: "Decoding audio with browser fallback…",
        messageMy: "Browser Fallback နဲ့ အသံကို ထုတ်ယူနေပါတယ်…",
      });
      const context = new AudioContextCtor();
      try {
        const buffer = await file.arrayBuffer();
        const decoded = await context.decodeAudioData(buffer.slice(0));
        if (decoded.duration > MAX_TRANSCRIPTION_SECONDS) {
          throw new Error("Video ကြာချိန် ၁၂ မိနစ်ထက် ပိုရှည်နေပါတယ်။ ၁၀ မိနစ်ဝန်းကျင် Video ကို ရွေးပါ။");
        }
        const channels = getChannelsFromAudioBuffer(decoded);
        const chunks = sliceDecodedAudioToChunks(channels, decoded.sampleRate, SUBTITLE_CHUNK_SECONDS);
        if (chunks.length > 0) {
          return { durationSeconds: decoded.duration, chunks };
        }
      } catch (fallbackError) {
        if (fallbackError instanceof Error && fallbackError.message.includes("၁၂ မိနစ်")) {
          throw fallbackError;
        }
      } finally {
        await context.close().catch(() => undefined);
      }
    }

    throw new Error("ဒီ Video ရဲ့ အသံဖော်မတ်ကို Browser က မဖတ်နိုင်ပါ။ MP4 (AAC audio) သို့မဟုတ် WebM ဖိုင်နဲ့ စမ်းကြည့်ပါ။");
  } finally {
    input.dispose();
  }
}
