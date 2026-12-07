import * as lamejs from "@breezystack/lamejs";
import { MAX_VOICEOVER_WAV_BYTES } from "./voiceover-audio-client";

type PcmWav = {
  channels: 1 | 2;
  sampleRate: number;
  pcmBlob: Blob;
  samples: Int16Array;
};

export type VoiceoverMp3Bundle = {
  combinedWav: Blob;
  partMp3: Blob[];
  completeMp3: Blob;
};

const MP3_BITRATE_KBPS = 96;
const MP3_FRAME_SAMPLES = 1152;

function readFourCC(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

async function readBlobArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(reader.result);
      else reject(new Error("The browser could not read the WAV audio data."));
    };
    reader.onerror = () => reject(reader.error ?? new Error("The browser failed to read the WAV audio data."));
    reader.onabort = () => reject(new Error("Reading the WAV audio data was aborted."));
    reader.readAsArrayBuffer(blob);
  });
}

async function readPcmWav(blob: Blob): Promise<PcmWav> {
  if (blob.type !== "audio/wav" || blob.size < 46 || blob.size > MAX_VOICEOVER_WAV_BYTES) {
    throw new Error("The audio segment is not a valid WAV file or exceeds the 24 MB conversion limit.");
  }
  const buffer = await readBlobArrayBuffer(blob);
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  if (readFourCC(view, 0) !== "RIFF" || readFourCC(view, 8) !== "WAVE"
    || view.getUint32(4, true) !== bytes.byteLength - 8) {
    throw new Error("The WAV container header is invalid.");
  }

  let channels: 1 | 2 | null = null;
  let sampleRate = 0;
  let blockAlign = 0;
  let bitsPerSample = 0;
  let audioFormat = 0;
  let dataOffset = -1;
  let dataLength = 0;
  let offset = 12;

  while (offset + 8 <= bytes.byteLength) {
    const chunkId = readFourCC(view, offset);
    const chunkLength = view.getUint32(offset + 4, true);
    const chunkStart = offset + 8;
    const chunkEnd = chunkStart + chunkLength;
    const paddedEnd = chunkEnd + (chunkLength & 1);
    if (chunkEnd > bytes.byteLength || paddedEnd > bytes.byteLength) {
      throw new Error("The WAV contains an incomplete audio chunk.");
    }

    if (chunkId === "fmt ") {
      if (chunkLength < 16 || audioFormat !== 0) {
        throw new Error("The WAV format chunk is invalid.");
      }
      audioFormat = view.getUint16(chunkStart, true);
      const channelCount = view.getUint16(chunkStart + 2, true);
      if (channelCount !== 1 && channelCount !== 2) {
        throw new Error("Only mono and stereo PCM WAV files can be converted.");
      }
      channels = channelCount;
      sampleRate = view.getUint32(chunkStart + 4, true);
      blockAlign = view.getUint16(chunkStart + 12, true);
      bitsPerSample = view.getUint16(chunkStart + 14, true);
    } else if (chunkId === "data") {
      if (dataOffset >= 0 || chunkLength === 0) {
        throw new Error("The WAV audio data chunk is invalid.");
      }
      dataOffset = chunkStart;
      dataLength = chunkLength;
    }
    offset = paddedEnd;
  }

  if (offset !== bytes.byteLength || audioFormat !== 1 || channels === null || dataOffset < 0
    || bitsPerSample !== 16 || sampleRate < 8_000 || sampleRate > 48_000
    || blockAlign !== channels * 2 || dataLength % blockAlign !== 0) {
    throw new Error("The WAV must contain mono or stereo 16-bit PCM audio at 8–48 kHz.");
  }

  const samples = new Int16Array(dataLength / 2);
  const pcmView = new DataView(buffer, dataOffset, dataLength);
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = pcmView.getInt16(index * 2, true);
  }
  return {
    channels,
    sampleRate,
    pcmBlob: blob.slice(dataOffset, dataOffset + dataLength),
    samples,
  };
}

async function encodePcmToMp3(
  samples: Int16Array,
  channels: 1 | 2,
  sampleRate: number,
  signal?: AbortSignal,
): Promise<Blob> {
  if (samples.length === 0 || samples.length % channels !== 0) {
    throw new Error("The PCM sample buffer is empty or misaligned.");
  }
  const encoder = new lamejs.Mp3Encoder(channels, sampleRate, MP3_BITRATE_KBPS);
  const frameCount = samples.length / channels;
  const output: BlobPart[] = [];
  let encodedFrameCount = 0;

  for (let frameOffset = 0; frameOffset < frameCount; frameOffset += MP3_FRAME_SAMPLES) {
    if (signal?.aborted) throw new DOMException("The MP3 conversion was aborted.", "AbortError");
    const frameEnd = Math.min(frameCount, frameOffset + MP3_FRAME_SAMPLES);
    let encoded: Uint8Array;
    if (channels === 1) {
      encoded = encoder.encodeBuffer(samples.subarray(frameOffset, frameEnd));
    } else {
      const left = new Int16Array(frameEnd - frameOffset);
      const right = new Int16Array(frameEnd - frameOffset);
      for (let frame = frameOffset; frame < frameEnd; frame += 1) {
        const outputIndex = frame - frameOffset;
        left[outputIndex] = samples[frame * 2];
        right[outputIndex] = samples[frame * 2 + 1];
      }
      encoded = encoder.encodeBuffer(left, right);
    }
    if (encoded.length > 0) output.push(Uint8Array.from(encoded));
    encodedFrameCount += 1;
    if (encodedFrameCount % 25 === 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  if (signal?.aborted) throw new DOMException("The MP3 conversion was aborted.", "AbortError");
  const finalFrame = encoder.flush();
  if (finalFrame.length > 0) output.push(Uint8Array.from(finalFrame));
  if (output.length === 0) throw new Error("The MP3 encoder did not produce audio data.");
  return new Blob(output, { type: "audio/mpeg" });
}

function makeWavHeader(channels: 1 | 2, sampleRate: number, pcmByteLength: number): ArrayBuffer {
  if (!Number.isSafeInteger(pcmByteLength) || pcmByteLength < 2 || pcmByteLength % (channels * 2) !== 0
    || pcmByteLength > 0xffff_ffff - 36) {
    throw new Error("The combined PCM audio size is invalid for WAV output.");
  }
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const writeText = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      view.setUint8(offset + index, value.charCodeAt(index));
    }
  };
  const blockAlign = channels * 2;
  writeText(0, "RIFF");
  view.setUint32(4, 36 + pcmByteLength, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, pcmByteLength, true);
  return header;
}

export async function buildVoiceoverMp3Bundle(
  wavParts: Blob[],
  signal?: AbortSignal,
): Promise<VoiceoverMp3Bundle> {
  if (wavParts.length !== 3) {
    throw new Error("Exactly three WAV segments are required to build the voice-over MP3 files.");
  }
  const parsedParts: PcmWav[] = [];
  for (const part of wavParts) {
    if (signal?.aborted) throw new DOMException("The MP3 conversion was aborted.", "AbortError");
    parsedParts.push(await readPcmWav(part));
  }

  const first = parsedParts[0];
  if (!first) throw new Error("The first WAV segment is missing.");
  for (const part of parsedParts) {
    if (part.channels !== first.channels || part.sampleRate !== first.sampleRate) {
      throw new Error("All three WAV segments must use the same PCM format.");
    }
  }

  const totalBytes = parsedParts.reduce((total, part) => total + part.pcmBlob.size, 0);
  const totalSamples = parsedParts.reduce((total, part) => total + part.samples.length, 0);
  if (!Number.isSafeInteger(totalBytes) || totalBytes > MAX_VOICEOVER_WAV_BYTES) {
    throw new Error("The combined WAV exceeds the 24 MB local processing limit.");
  }

  const combinedSamples = new Int16Array(totalSamples);
  let sampleOffset = 0;
  for (const part of parsedParts) {
    combinedSamples.set(part.samples, sampleOffset);
    sampleOffset += part.samples.length;
  }

  const partMp3: Blob[] = [];
  for (const part of parsedParts) {
    partMp3.push(await encodePcmToMp3(part.samples, part.channels, part.sampleRate, signal));
  }
  const completeMp3 = await encodePcmToMp3(combinedSamples, first.channels, first.sampleRate, signal);
  const combinedWav = new Blob([
    makeWavHeader(first.channels, first.sampleRate, totalBytes),
    ...parsedParts.map((part) => part.pcmBlob),
  ], { type: "audio/wav" });

  return { combinedWav, partMp3, completeMp3 };
}

export async function convertWavToMp3(blob: Blob, signal?: AbortSignal): Promise<Blob> {
  const pcm = await readPcmWav(blob);
  return encodePcmToMp3(pcm.samples, pcm.channels, pcm.sampleRate, signal);
}
