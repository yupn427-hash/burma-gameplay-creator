const MAX_LOCAL_WAV_BYTES = 24_000_000;
const MIN_WAV_SAMPLE_RATE = 16_000;
const MAX_WAV_SAMPLE_RATE = 48_000;
const MAX_WAV_DURATION_SECONDS = 600;

function resampleChannel(source: Float32Array, sourceRate: number, targetRate: number): Float32Array {
  if (sourceRate === targetRate || source.length === 0) return source;
  const outputLength = Math.max(1, Math.round((source.length * targetRate) / sourceRate));
  const output = new Float32Array(outputLength);
  if (outputLength === 1) {
    output[0] = source[0] ?? 0;
    return output;
  }
  const ratio = (source.length - 1) / (outputLength - 1);
  for (let index = 0; index < outputLength; index += 1) {
    const position = index * ratio;
    const left = Math.floor(position);
    const right = Math.min(source.length - 1, left + 1);
    const fraction = position - left;
    const a = source[left] ?? 0;
    const b = source[right] ?? a;
    output[index] = a + (b - a) * fraction;
  }
  return output;
}

export function encodePcm16WavFromChannels(channelsInput: Float32Array[], sampleRateInput: number): Blob {
  if (channelsInput.length === 0) {
    throw new Error("The audio contains no channels to encode.");
  }
  if (!Number.isFinite(sampleRateInput) || sampleRateInput <= 0) {
    throw new Error("Audio sample rate must be a positive number.");
  }

  let targetSampleRate = Math.round(sampleRateInput);
  if (targetSampleRate < MIN_WAV_SAMPLE_RATE) targetSampleRate = 24_000;
  else if (targetSampleRate > MAX_WAV_SAMPLE_RATE) targetSampleRate = 48_000;

  const rawChannels = channelsInput.slice(0, 2);
  const resampledChannels = targetSampleRate === sampleRateInput
    ? rawChannels
    : rawChannels.map((channel) => resampleChannel(channel, sampleRateInput, targetSampleRate));

  const frameCount = Math.min(...resampledChannels.map((channel) => channel.length));
  if (frameCount < 1) {
    throw new Error("The audio recording is empty.");
  }

  const durationSeconds = frameCount / targetSampleRate;
  if (durationSeconds > MAX_WAV_DURATION_SECONDS) {
    throw new Error("Audio exceeds the 10-minute (600 second) local editing limit.");
  }

  const numChannels = resampledChannels.length;
  const blockAlign = numChannels * 2;
  const dataBytes = frameCount * blockAlign;
  if (dataBytes + 44 > MAX_LOCAL_WAV_BYTES) {
    throw new Error("The encoded WAV exceeds the 24 MB local editing limit. Trim or shorten the audio first.");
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
  view.setUint16(22, numChannels, true);
  view.setUint32(24, targetSampleRate, true);
  view.setUint32(28, targetSampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, dataBytes, true);

  let byteOffset = 44;
  for (let frame = 0; frame < frameCount; frame += 1) {
    for (let ch = 0; ch < numChannels; ch += 1) {
      const sample = Math.max(-1, Math.min(1, resampledChannels[ch]?.[frame] ?? 0));
      const int16 = sample < 0 ? Math.round(sample * 32768) : Math.round(sample * 32767);
      view.setInt16(byteOffset, Math.max(-32768, Math.min(32767, int16)), true);
      byteOffset += 2;
    }
  }

  return new Blob([buffer], { type: "audio/wav" });
}

export function encodeAudioBufferToPcm16Wav(audioBuffer: AudioBuffer): Blob {
  const channelCount = Math.max(1, Math.min(2, audioBuffer.numberOfChannels));
  const channels: Float32Array[] = [];
  for (let index = 0; index < channelCount; index += 1) {
    channels.push(audioBuffer.getChannelData(index));
  }
  return encodePcm16WavFromChannels(channels, audioBuffer.sampleRate);
}

export async function decodeAudioBlobToPcm16Wav(blob: Blob): Promise<Blob> {
  if (!blob || blob.size === 0) {
    throw new Error("The selected audio is empty.");
  }
  const AudioContextCtor = window.AudioContext
    ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextCtor) {
    throw new Error("This browser does not support Web Audio decoding.");
  }
  const context = new AudioContextCtor();
  try {
    const arrayBuffer = typeof blob.arrayBuffer === "function"
      ? await blob.arrayBuffer()
      : await new Response(blob).arrayBuffer();
    const decoded = await context.decodeAudioData(arrayBuffer.slice(0));
    return encodeAudioBufferToPcm16Wav(decoded);
  } finally {
    await context.close().catch(() => undefined);
  }
}

export function formatScriptIntoFourSectionsLocally(script: string): string {
  const trimmed = script.trim();
  if (!trimmed) return "";

  const existingParagraphs = trimmed
    .split(/\r?\n\s*\r?\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  if (existingParagraphs.length === 4) {
    return existingParagraphs.join("\n\n");
  }
  if (existingParagraphs.length > 4) {
    const hook = existingParagraphs[0] ?? "";
    const ending = existingParagraphs[existingParagraphs.length - 1] ?? "";
    const climax = existingParagraphs[existingParagraphs.length - 2] ?? "";
    const mainStory = existingParagraphs.slice(1, existingParagraphs.length - 2).join(" ");
    return [hook, mainStory, climax, ending].join("\n\n");
  }

  const sentences = (trimmed.match(/[^။.!?\n]+[။.!?]?/gu) ?? [])
    .map((item) => item.trim())
    .filter(Boolean);

  if (sentences.length < 4) {
    throw new Error("Write at least four sentences or lines before formatting into four sections.");
  }

  const weights = [0.18, 0.38, 0.26, 0.18];
  const totalChars = sentences.reduce((sum, item) => sum + item.length, 0);
  const sections: string[][] = [[], [], [], []];
  let sentenceIndex = 0;

  for (let bucket = 0; bucket < 4; bucket += 1) {
    const remainingBuckets = 3 - bucket;
    const maxAllowedIndex = sentences.length - remainingBuckets;
    const targetChars = totalChars * (weights[bucket] ?? 0.25);
    let bucketChars = 0;

    while (sentenceIndex < maxAllowedIndex) {
      const nextSentence = sentences[sentenceIndex];
      if (!nextSentence) break;
      sections[bucket]?.push(nextSentence);
      bucketChars += nextSentence.length;
      sentenceIndex += 1;
      if (bucket < 3 && bucketChars >= targetChars) break;
    }
  }

  while (sentenceIndex < sentences.length) {
    const extra = sentences[sentenceIndex];
    if (extra) sections[3]?.push(extra);
    sentenceIndex += 1;
  }

  return sections.map((group) => group.join(" ")).join("\n\n");
}
