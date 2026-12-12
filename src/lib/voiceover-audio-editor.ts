export type VoiceoverAudioEditOptions = {
  trimStartSeconds: number;
  trimEndSeconds: number;
  fadeInSeconds: number;
  fadeOutSeconds: number;
  gainDb: number;
};

type PcmWavInfo = {
  sampleRate: number;
  channels: number;
  blockAlign: number;
  dataOffset: number;
  dataBytes: number;
  totalFrames: number;
  duration: number;
};

const MAX_EDITABLE_WAV_BYTES = 24_000_000;
const PROCESSING_CHUNK_SECONDS = 30;

function readFourCC(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
}

async function readBlobArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(reader.result);
      else reject(new Error("The browser could not read the WAV data."));
    };
    reader.onerror = () => reject(reader.error ?? new Error("The browser failed to read the WAV data."));
    reader.onabort = () => reject(new Error("Reading the WAV data was aborted."));
    reader.readAsArrayBuffer(blob);
  });
}


async function inspectPcmWav(blob: Blob): Promise<PcmWavInfo> {
  if (blob.size < 44 || blob.size > MAX_EDITABLE_WAV_BYTES) {
    throw new Error("The WAV file is empty, incomplete, or larger than the 24 MB local editing limit.");
  }
  const initial = new Uint8Array(await readBlobArrayBuffer(blob.slice(0, 12)));
  const initialView = new DataView(initial.buffer, initial.byteOffset, initial.byteLength);
  if (readFourCC(initial, 0) !== "RIFF" || readFourCC(initial, 8) !== "WAVE" || initialView.getUint32(4, true) !== blob.size - 8) {
    throw new Error("The WAV RIFF header is invalid or incomplete.");
  }

  let offset = 12;
  let format: { channels: number; sampleRate: number; byteRate: number; blockAlign: number; bitsPerSample: number } | null = null;
  let dataOffset = -1;
  let dataBytes = 0;

  while (offset + 8 <= blob.size) {
    const chunkHeader = new Uint8Array(await readBlobArrayBuffer(blob.slice(offset, offset + 8)));
    const chunkView = new DataView(chunkHeader.buffer, chunkHeader.byteOffset, chunkHeader.byteLength);
    const chunkId = readFourCC(chunkHeader, 0);
    const chunkSize = chunkView.getUint32(4, true);
    const chunkStart = offset + 8;
    const chunkEnd = chunkStart + chunkSize;
    const paddedEnd = chunkEnd + (chunkSize & 1);
    if (chunkEnd > blob.size || paddedEnd > blob.size) throw new Error("The WAV contains a truncated chunk.");

    if (chunkId === "fmt ") {
      if (format || chunkSize < 16) throw new Error("The WAV format chunk is invalid.");
      const fmtBytes = new Uint8Array(await readBlobArrayBuffer(blob.slice(chunkStart, chunkStart + 16)));
      const fmt = new DataView(fmtBytes.buffer, fmtBytes.byteOffset, fmtBytes.byteLength);
      if (fmt.getUint16(0, true) !== 1) throw new Error("Only uncompressed PCM16 WAV audio is supported for editing.");
      format = {
        channels: fmt.getUint16(2, true),
        sampleRate: fmt.getUint32(4, true),
        byteRate: fmt.getUint32(8, true),
        blockAlign: fmt.getUint16(12, true),
        bitsPerSample: fmt.getUint16(14, true),
      };
    } else if (chunkId === "data") {
      if (dataOffset >= 0 || chunkSize === 0) throw new Error("The WAV audio data chunk is invalid.");
      dataOffset = chunkStart;
      dataBytes = chunkSize;
    }
    offset = paddedEnd;
  }

  if (offset !== blob.size || !format || dataOffset < 0) throw new Error("The WAV is missing a valid format or audio data chunk.");
  const { channels, sampleRate, byteRate, blockAlign, bitsPerSample } = format;
  if ((channels !== 1 && channels !== 2) || sampleRate < 16_000 || sampleRate > 48_000
    || bitsPerSample !== 16 || blockAlign !== channels * 2 || byteRate !== sampleRate * blockAlign
    || dataBytes % blockAlign !== 0) {
    throw new Error("The WAV must use mono or stereo PCM16 audio at 16–48 kHz.");
  }

  const totalFrames = dataBytes / blockAlign;
  const duration = totalFrames / sampleRate;
  if (!Number.isFinite(duration) || duration <= 0 || duration > 600) {
    throw new Error("The audio duration is outside the supported 1–10 minute editing range.");
  }
  return { sampleRate, channels, blockAlign, dataOffset, dataBytes, totalFrames, duration };
}

function makeWavHeader(info: Pick<PcmWavInfo, "sampleRate" | "channels" | "blockAlign">, dataBytes: number): ArrayBuffer {
  if (!Number.isSafeInteger(dataBytes) || dataBytes < 1 || dataBytes > 0xffff_ffff - 36) {
    throw new Error("The exported WAV data size is invalid.");
  }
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
  view.setUint16(22, info.channels, true);
  view.setUint32(24, info.sampleRate, true);
  view.setUint32(28, info.sampleRate * info.blockAlign, true);
  view.setUint16(32, info.blockAlign, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, dataBytes, true);
  return header;
}

function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function buildWavRange(
  blob: Blob,
  info: PcmWavInfo,
  startFrame: number,
  endFrame: number,
  transform?: (sample: number, outputFrame: number, totalFrames: number) => number,
): Promise<Blob> {
  const frameCount = endFrame - startFrame;
  const dataBytes = frameCount * info.blockAlign;
  if (frameCount < 1 || dataBytes + 44 > MAX_EDITABLE_WAV_BYTES) {
    throw new Error("The edited WAV would exceed the 24 MB local editing limit or contain no audio.");
  }

  const parts: BlobPart[] = [makeWavHeader(info, dataBytes)];
  const chunkFrames = Math.max(1, info.sampleRate * PROCESSING_CHUNK_SECONDS);
  for (let chunkStart = 0; chunkStart < frameCount; chunkStart += chunkFrames) {
    const chunkEnd = Math.min(frameCount, chunkStart + chunkFrames);
    const sourceStart = info.dataOffset + (startFrame + chunkStart) * info.blockAlign;
    const sourceEnd = info.dataOffset + (startFrame + chunkEnd) * info.blockAlign;
    const sourceBuffer = await readBlobArrayBuffer(blob.slice(sourceStart, sourceEnd));
    const outputBuffer = transform ? sourceBuffer.slice(0) : sourceBuffer;
    if (transform) {
      const samples = new DataView(outputBuffer);
      for (let frame = 0; frame < chunkEnd - chunkStart; frame += 1) {
        const absoluteOutputFrame = chunkStart + frame;
        for (let channel = 0; channel < info.channels; channel += 1) {
          const sampleOffset = frame * info.blockAlign + channel * 2;
          const sourceSample = samples.getInt16(sampleOffset, true);
          const processed = Math.max(-32768, Math.min(32767, Math.round(transform(sourceSample, absoluteOutputFrame, frameCount))));
          samples.setInt16(sampleOffset, processed, true);
        }
      }
    }
    parts.push(outputBuffer);
    await yieldToBrowser();
  }
  return new Blob(parts, { type: "audio/wav" });
}

export async function processVoiceoverWav(
  blob: Blob,
  options: VoiceoverAudioEditOptions,
): Promise<Blob> {
  if (![options.trimStartSeconds, options.trimEndSeconds, options.fadeInSeconds, options.fadeOutSeconds, options.gainDb].every(Number.isFinite)) {
    throw new Error("All audio editing values must be valid numbers.");
  }
  const info = await inspectPcmWav(blob);
  const startSeconds = Math.max(0, Math.min(info.duration - 0.05, options.trimStartSeconds));
  const endSeconds = Math.max(startSeconds + 0.05, Math.min(info.duration, options.trimEndSeconds));
  if (endSeconds <= startSeconds) throw new Error("Choose a valid trim range.");

  const startFrame = Math.floor(startSeconds * info.sampleRate);
  const endFrame = Math.min(info.totalFrames, Math.floor(endSeconds * info.sampleRate));
  const frameCount = endFrame - startFrame;
  if (frameCount / info.sampleRate < 0.05) throw new Error("The edited audio is too short to export.");

  const fadeInFrames = Math.min(frameCount, Math.floor(Math.max(0, options.fadeInSeconds) * info.sampleRate));
  const fadeOutFrames = Math.min(frameCount, Math.floor(Math.max(0, options.fadeOutSeconds) * info.sampleRate));
  const gain = 10 ** (Math.max(-24, Math.min(12, options.gainDb)) / 20);
  return buildWavRange(blob, info, startFrame, endFrame, (sample, frame, totalFrames) => {
    let envelope = 1;
    if (fadeInFrames > 0 && frame < fadeInFrames) envelope = Math.min(envelope, frame / fadeInFrames);
    const fadeOutPosition = totalFrames - frame - 1;
    if (fadeOutFrames > 0 && fadeOutPosition < fadeOutFrames) {
      envelope = Math.min(envelope, fadeOutPosition / fadeOutFrames);
    }
    return sample * gain * envelope;
  });
}

/**
 * Normalize average PCM signal level toward a target RMS while respecting a
 * peak ceiling. This is RMS normalization, not EBU R128 / LUFS broadcast
 * loudness measurement.
 */
export async function normalizeVoiceoverWav(
  blob: Blob,
  targetRmsDbfs = -18,
  peakCeilingDbfs = -1,
): Promise<Blob> {
  if (!Number.isFinite(targetRmsDbfs) || targetRmsDbfs < -30 || targetRmsDbfs > -12
    || !Number.isFinite(peakCeilingDbfs) || peakCeilingDbfs < -6 || peakCeilingDbfs > -0.1) {
    throw new Error("RMS target must be -30 to -12 dBFS and peak ceiling must be -6 to -0.1 dBFS.");
  }

  const info = await inspectPcmWav(blob);
  const chunkFrames = Math.max(1, info.sampleRate * PROCESSING_CHUNK_SECONDS);
  let sumSquares = 0;
  let sampleCount = 0;
  let peak = 0;

  for (let startFrame = 0; startFrame < info.totalFrames; startFrame += chunkFrames) {
    const endFrame = Math.min(info.totalFrames, startFrame + chunkFrames);
    const start = info.dataOffset + startFrame * info.blockAlign;
    const end = info.dataOffset + endFrame * info.blockAlign;
    const bytes = new Uint8Array(await readBlobArrayBuffer(blob.slice(start, end)));
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    for (let offset = 0; offset < bytes.byteLength; offset += 2) {
      const sample = view.getInt16(offset, true);
      const normalized = sample / 32768;
      peak = Math.max(peak, Math.abs(normalized));
      sumSquares += normalized * normalized;
      sampleCount += 1;
    }
    await yieldToBrowser();
  }

  const rms = Math.sqrt(sumSquares / Math.max(1, sampleCount));
  if (rms <= 0 || peak <= 0) throw new Error("Cannot normalize a silent WAV file.");
  const targetRms = 10 ** (targetRmsDbfs / 20);
  const peakCeiling = 10 ** (peakCeilingDbfs / 20);
  const requestedGain = targetRms / rms;
  const safeGain = Math.min(requestedGain, peakCeiling / peak);
  if (!Number.isFinite(safeGain) || safeGain <= 0) throw new Error("The calculated normalization gain is invalid.");

  return buildWavRange(blob, info, 0, info.totalFrames, (sample) => sample * safeGain);
}

export async function splitVoiceoverWav(blob: Blob, splitAtSeconds: number): Promise<[Blob, Blob]> {
  const info = await inspectPcmWav(blob);
  if (!Number.isFinite(splitAtSeconds) || splitAtSeconds < 0.05 || splitAtSeconds > info.duration - 0.05) {
    throw new Error("Choose a split point away from the start and end of the audio.");
  }
  const splitFrame = Math.floor(splitAtSeconds * info.sampleRate);
  const first = await buildWavRange(blob, info, 0, splitFrame);
  const second = await buildWavRange(blob, info, splitFrame, info.totalFrames);
  return [first, second];
}

export async function getVoiceoverWaveform(blob: Blob, barCount = 72): Promise<number[]> {
  const info = await inspectPcmWav(blob);
  const requestedCount = Number.isFinite(barCount) ? Math.floor(barCount) : 72;
  const count = Math.max(8, Math.min(160, requestedCount));
  const peaks = new Float32Array(count);
  const chunkFrames = Math.max(1, info.sampleRate * PROCESSING_CHUNK_SECONDS);

  for (let chunkStart = 0; chunkStart < info.totalFrames; chunkStart += chunkFrames) {
    const chunkEnd = Math.min(info.totalFrames, chunkStart + chunkFrames);
    const bytes = new Uint8Array(await readBlobArrayBuffer(blob.slice(
      info.dataOffset + chunkStart * info.blockAlign,
      info.dataOffset + chunkEnd * info.blockAlign,
    )));
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let frame = 0; frame < chunkEnd - chunkStart; frame += 1) {
      const absoluteFrame = chunkStart + frame;
      const bar = Math.min(count - 1, Math.floor(absoluteFrame * count / info.totalFrames));
      let mono = 0;
      for (let channel = 0; channel < info.channels; channel += 1) {
        mono += Math.abs(view.getInt16(frame * info.blockAlign + channel * 2, true)) / 32768;
      }
      peaks[bar] = Math.max(peaks[bar], mono / info.channels);
    }
    await yieldToBrowser();
  }

  let maxPeak = 0.04;
  for (const peak of peaks) maxPeak = Math.max(maxPeak, peak);
  return Array.from(peaks, (peak) => Math.max(0.04, peak) / maxPeak);
}
