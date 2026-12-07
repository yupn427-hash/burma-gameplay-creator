export type VoiceoverAudioEditOptions = {
  trimStartSeconds: number;
  trimEndSeconds: number;
  fadeInSeconds: number;
  fadeOutSeconds: number;
  gainDb: number;
};

const MAX_EDITABLE_WAV_BYTES = 24_000_000;
const MAX_EDITABLE_DURATION_SECONDS = 600;

function getAudioContextConstructor(): typeof AudioContext {
  const AudioContextConstructor = window.AudioContext;
  if (!AudioContextConstructor) throw new Error("Web Audio is not supported by this browser.");
  return AudioContextConstructor;
}

async function decodeAudio(blob: Blob): Promise<{ context: AudioContext; buffer: AudioBuffer }> {
  if (blob.size < 44 || blob.size > MAX_EDITABLE_WAV_BYTES) {
    throw new Error("The WAV file is empty, incomplete, or larger than the 24 MB editing limit.");
  }
  const input = await blob.arrayBuffer();
  if (input.byteLength < 44) throw new Error("The WAV header is incomplete.");
  const header = new DataView(input);
  const readFourCC = (offset: number) => String.fromCharCode(
    header.getUint8(offset),
    header.getUint8(offset + 1),
    header.getUint8(offset + 2),
    header.getUint8(offset + 3),
  );
  const sourceSampleRate = header.getUint32(24, true);
  if (readFourCC(0) !== "RIFF" || readFourCC(8) !== "WAVE" || readFourCC(12) !== "fmt " || sourceSampleRate < 16_000 || sourceSampleRate > 48_000) {
    throw new Error("The WAV header or sample rate is not supported.");
  }
  const context = new (getAudioContextConstructor())({ sampleRate: sourceSampleRate });
  try {
    const buffer = await context.decodeAudioData(input);
    if (buffer.duration <= 0 || buffer.duration > MAX_EDITABLE_DURATION_SECONDS) {
      throw new Error("The audio duration is outside the supported 1–10 minute editing range.");
    }
    return { context, buffer };
  } catch (error) {
    await context.close().catch(() => undefined);
    throw error;
  }
}

function encodePcmWav(channels: Float32Array[], sampleRate: number): Blob {
  const channelCount = channels.length;
  const frameCount = channels[0]?.length ?? 0;
  if ((channelCount !== 1 && channelCount !== 2) || frameCount < 1) {
    throw new Error("The decoded audio has an unsupported channel layout.");
  }
  const bytesPerSample = 2;
  const blockAlign = channelCount * bytesPerSample;
  const dataSize = frameCount * blockAlign;
  if (dataSize + 44 > MAX_EDITABLE_WAV_BYTES) throw new Error("The edited WAV would exceed the 24 MB local editing limit.");
  const output = new ArrayBuffer(44 + dataSize);
  const view = new DataView(output);
  const writeText = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
  };
  writeText(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channelCount, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let frame = 0; frame < frameCount; frame += 1) {
    for (let channel = 0; channel < channelCount; channel += 1) {
      const sample = Math.max(-1, Math.min(1, channels[channel][frame]));
      view.setInt16(offset, sample < 0 ? Math.round(sample * 32768) : Math.round(sample * 32767), true);
      offset += bytesPerSample;
    }
  }
  return new Blob([output], { type: "audio/wav" });
}

function encodeSlice(buffer: AudioBuffer, startFrame: number, endFrame: number): Blob {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
    buffer.getChannelData(channel).slice(startFrame, endFrame),
  );
  return encodePcmWav(channels, buffer.sampleRate);
}

export async function processVoiceoverWav(
  blob: Blob,
  options: VoiceoverAudioEditOptions,
): Promise<Blob> {
  if (![options.trimStartSeconds, options.trimEndSeconds, options.fadeInSeconds, options.fadeOutSeconds, options.gainDb].every(Number.isFinite)) {
    throw new Error("All audio editing values must be valid numbers.");
  }
  const { context, buffer } = await decodeAudio(blob);
  try {
    const duration = buffer.duration;
    const start = Math.max(0, Math.min(duration - 0.05, options.trimStartSeconds));
    const end = Math.max(start + 0.05, Math.min(duration, options.trimEndSeconds));
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      throw new Error("Choose a valid trim range.");
    }
    const startFrame = Math.floor(start * buffer.sampleRate);
    const endFrame = Math.min(buffer.length, Math.floor(end * buffer.sampleRate));
    const frameCount = endFrame - startFrame;
    const outputDuration = frameCount / buffer.sampleRate;
    const fadeInFrames = Math.min(frameCount, Math.floor(Math.max(0, options.fadeInSeconds) * buffer.sampleRate));
    const fadeOutFrames = Math.min(frameCount, Math.floor(Math.max(0, options.fadeOutSeconds) * buffer.sampleRate));
    const gain = 10 ** (Math.max(-24, Math.min(12, options.gainDb)) / 20);
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) => {
      const source = buffer.getChannelData(channel);
      const target = new Float32Array(frameCount);
      for (let frame = 0; frame < frameCount; frame += 1) {
        let envelope = 1;
        if (fadeInFrames > 0 && frame < fadeInFrames) envelope = Math.min(envelope, frame / fadeInFrames);
        const fadeOutPosition = frameCount - frame - 1;
        if (fadeOutFrames > 0 && fadeOutPosition < fadeOutFrames) {
          envelope = Math.min(envelope, fadeOutPosition / fadeOutFrames);
        }
        target[frame] = source[startFrame + frame] * gain * envelope;
      }
      return target;
    });
    if (outputDuration < 0.05) throw new Error("The edited audio is too short to export.");
    return encodePcmWav(channels, buffer.sampleRate);
  } finally {
    await context.close().catch(() => undefined);
  }
}

export async function splitVoiceoverWav(blob: Blob, splitAtSeconds: number): Promise<[Blob, Blob]> {
  const { context, buffer } = await decodeAudio(blob);
  try {
    if (!Number.isFinite(splitAtSeconds) || splitAtSeconds < 0.05 || splitAtSeconds > buffer.duration - 0.05) {
      throw new Error("Choose a split point away from the start and end of the audio.");
    }
    const splitFrame = Math.floor(splitAtSeconds * buffer.sampleRate);
    return [
      encodeSlice(buffer, 0, splitFrame),
      encodeSlice(buffer, splitFrame, buffer.length),
    ];
  } finally {
    await context.close().catch(() => undefined);
  }
}

export async function getVoiceoverWaveform(blob: Blob, barCount = 72): Promise<number[]> {
  const { context, buffer } = await decodeAudio(blob);
  try {
    const count = Math.max(8, Math.min(160, Math.floor(barCount)));
    const peaks: number[] = [];
    const samplesPerBar = Math.max(1, Math.floor(buffer.length / count));
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel));
    for (let bar = 0; bar < count; bar += 1) {
      const start = bar * samplesPerBar;
      const end = bar === count - 1 ? buffer.length : Math.min(buffer.length, start + samplesPerBar);
      let peak = 0;
      for (let frame = start; frame < end; frame += 1) {
        let mono = 0;
        for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
          mono += Math.abs(channels[channel][frame] ?? 0);
        }
        peak = Math.max(peak, mono / buffer.numberOfChannels);
      }
      peaks.push(Math.max(0.04, peak));
    }
    const maxPeak = Math.max(...peaks, 0.04);
    return peaks.map((peak) => peak / maxPeak);
  } finally {
    await context.close().catch(() => undefined);
  }
}
