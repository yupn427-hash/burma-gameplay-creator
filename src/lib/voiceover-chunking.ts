export type VoiceoverLanguage = "my" | "en" | "mixed";

export type VoiceoverTextChunk = {
  index: number;
  text: string;
  estimatedSeconds: number;
};

export type VoiceoverChunkLocation = {
  paragraphIndex: number;
  nextSearchOffset: number;
};

/** Locate a trimmed TTS chunk in the original script and identify its paragraph. */
export function locateVoiceoverChunkParagraph(
  script: string,
  chunkText: string,
  searchFrom = 0,
  fallbackParagraphIndex = 0,
): VoiceoverChunkLocation {
  const safeSearchFrom = Number.isSafeInteger(searchFrom) && searchFrom >= 0 ? searchFrom : 0;
  const safeFallback = Number.isSafeInteger(fallbackParagraphIndex) && fallbackParagraphIndex >= 0
    ? fallbackParagraphIndex
    : 0;
  if (!chunkText) return { paragraphIndex: safeFallback, nextSearchOffset: safeSearchFrom };

  const sourceOffset = script.indexOf(chunkText, safeSearchFrom);
  if (sourceOffset < 0) {
    return { paragraphIndex: safeFallback, nextSearchOffset: safeSearchFrom };
  }

  return {
    paragraphIndex: script.slice(0, sourceOffset).split(/\n\s*\n/).length - 1,
    nextSearchOffset: sourceOffset + chunkText.length,
  };
}

export function estimateVoiceoverChunkSeconds(text: string, language: VoiceoverLanguage): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const burmeseCharacters = (trimmed.match(/[\u1000-\u109F\uAA60-\uAA7F]/g) ?? []).length;
  const englishWords = trimmed.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g)?.length ?? 0;
  const otherWords = trimmed.split(/\s+/).filter(Boolean).length;
  const seconds = language === "my"
    ? burmeseCharacters / 7.5
    : language === "en"
      ? englishWords / 2.6
      : burmeseCharacters / 7.5 + englishWords / 2.6;
  return Math.max(1, Math.ceil(seconds || otherWords / 2.6));
}

function splitOversizedText(text: string, language: VoiceoverLanguage, maxSeconds: number): string[] {
  const pieces: string[] = [];
  let current = "";
  for (const character of Array.from(text)) {
    const candidate = current + character;
    if (current && estimateVoiceoverChunkSeconds(candidate, language) > maxSeconds) {
      pieces.push(current);
      current = character;
    } else {
      current = candidate;
    }
  }
  if (current) pieces.push(current);
  return pieces;
}

/**
 * Split narration at sentence boundaries where possible. The 45-second target
 * leaves headroom below the hard 60-second chunk ceiling for language variance.
 */
export function splitVoiceoverText(
  text: string,
  language: VoiceoverLanguage,
  targetSeconds = 45,
  maxSeconds = 60,
): VoiceoverTextChunk[] {
  if (!Number.isFinite(targetSeconds) || !Number.isFinite(maxSeconds)
    || targetSeconds < 10 || maxSeconds < targetSeconds || maxSeconds > 60) {
    throw new Error("Voice-over chunk duration settings are invalid.");
  }
  const source = text.trim();
  if (!source) return [];

  const sentences = source.match(/[^.!?။၊\n]+[.!?။၊]*\s*|\n+/gu) ?? [source];
  const units: string[] = [];
  for (const sentence of sentences) {
    if (estimateVoiceoverChunkSeconds(sentence, language) > maxSeconds) {
      units.push(...splitOversizedText(sentence, language, maxSeconds));
    } else {
      units.push(sentence);
    }
  }

  const chunks: VoiceoverTextChunk[] = [];
  let current = "";
  for (const unit of units) {
    const candidate = current + unit;
    const candidateSeconds = estimateVoiceoverChunkSeconds(candidate, language);
    if (current && candidateSeconds > targetSeconds) {
      chunks.push({ index: chunks.length, text: current.trim(), estimatedSeconds: estimateVoiceoverChunkSeconds(current, language) });
      current = unit;
    } else {
      current = candidate;
    }
  }
  if (current.trim()) {
    chunks.push({ index: chunks.length, text: current.trim(), estimatedSeconds: estimateVoiceoverChunkSeconds(current, language) });
  }

  const bounded: VoiceoverTextChunk[] = [];
  for (const chunk of chunks) {
    if (chunk.estimatedSeconds <= maxSeconds) {
      bounded.push({ ...chunk, index: bounded.length });
      continue;
    }
    for (const part of splitOversizedText(chunk.text, language, maxSeconds)) {
      if (part.trim()) bounded.push({
        index: bounded.length,
        text: part.trim(),
        estimatedSeconds: estimateVoiceoverChunkSeconds(part, language),
      });
    }
  }
  return bounded;
}

/** Return a deliberate, punctuation-aware pause after a completed TTS segment. */
/** Add documented Gemini TTS pause markers only between spoken clauses; keep source text unchanged. */
export function addVoiceoverPauseMarkers(text: string): string {
  return text
    .replace(/([.!?။])(\s+)(?=\S)/gu, "$1<long pause>$2")
    .replace(/([၊,;:])(\s+)(?=\S)/gu, "$1<short pause>$2");
}

export function getVoiceoverPauseAfterMs(text: string): number {
  const ending = Array.from(text.trimEnd()).at(-1);
  if (!ending) return 0;
  if (/[.!?။]/u.test(ending)) return 260;
  if (/[၊,;:]/u.test(ending)) return 150;
  return 0;
}

type PcmWavFormat = {
  channels: number;
  sampleRate: number;
  byteRate: number;
  blockAlign: number;
  bitsPerSample: number;
};

type ParsedWav = {
  format: PcmWavFormat;
  data: Uint8Array;
};

function readFourCC(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
}

async function readBlobArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(reader.result);
      else reject(new Error("The browser could not read a WAV segment."));
    };
    reader.onerror = () => reject(reader.error ?? new Error("The browser failed to read a WAV segment."));
    reader.onabort = () => reject(new Error("Reading a WAV segment was aborted."));
    reader.readAsArrayBuffer(blob);
  });
}

async function parsePcmWav(blob: Blob): Promise<ParsedWav> {
  if (blob.type && blob.type !== "audio/wav" && blob.type !== "audio/x-wav") {
    throw new Error("A generated audio segment is not WAV.");
  }
  if (blob.size < 44) throw new Error("A generated WAV segment is incomplete.");
  const bytes = new Uint8Array(await readBlobArrayBuffer(blob));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (readFourCC(bytes, 0) !== "RIFF" || readFourCC(bytes, 8) !== "WAVE" || view.getUint32(4, true) !== bytes.length - 8) {
    throw new Error("A generated WAV segment has an invalid RIFF header.");
  }

  let format: PcmWavFormat | null = null;
  let data: Uint8Array | null = null;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const id = readFourCC(bytes, offset);
    const size = view.getUint32(offset + 4, true);
    const start = offset + 8;
    const end = start + size;
    const paddedEnd = end + (size & 1);
    if (end > bytes.length || paddedEnd > bytes.length) throw new Error("A generated WAV segment contains a truncated chunk.");
    if (id === "fmt ") {
      if (format || size < 16 || view.getUint16(start, true) !== 1) {
        throw new Error("Only PCM WAV audio is supported.");
      }
      format = {
        channels: view.getUint16(start + 2, true),
        sampleRate: view.getUint32(start + 4, true),
        byteRate: view.getUint32(start + 8, true),
        blockAlign: view.getUint16(start + 12, true),
        bitsPerSample: view.getUint16(start + 14, true),
      };
    } else if (id === "data") {
      if (data || size < 1) throw new Error("A generated WAV segment must contain one non-empty audio data chunk.");
      data = bytes.slice(start, end);
    }
    offset = paddedEnd;
  }

  if (offset !== bytes.length || !format || !data) throw new Error("A generated WAV segment is missing its format or audio data.");
  const { channels, sampleRate, byteRate, blockAlign, bitsPerSample } = format;
  if ((channels !== 1 && channels !== 2) || sampleRate < 16_000 || sampleRate > 48_000
    || bitsPerSample !== 16 || blockAlign !== channels * 2
    || byteRate !== sampleRate * blockAlign || data.length % blockAlign !== 0) {
    throw new Error("Generated audio must use mono or stereo PCM16 WAV at 16–48 kHz.");
  }
  return { format, data };
}

function createWavHeader(format: PcmWavFormat, dataBytes: number): ArrayBuffer {
  if (!Number.isSafeInteger(dataBytes) || dataBytes < 1 || dataBytes > 0xffff_ffff - 36) {
    throw new Error("The merged WAV size is invalid.");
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
  view.setUint16(22, format.channels, true);
  view.setUint32(24, format.sampleRate, true);
  view.setUint32(28, format.byteRate, true);
  view.setUint16(32, format.blockAlign, true);
  view.setUint16(34, format.bitsPerSample, true);
  writeText(36, "data");
  view.setUint32(40, dataBytes, true);
  return header;
}

/** Merge completed PCM16 WAV chunks without decoding/re-encoding their samples. */
export async function mergeVoiceoverWavSegments(segments: Blob[], maxBytes = 24_000_000, pauseAfterMs: number[] = []): Promise<Blob> {
  if (segments.length === 0) throw new Error("There are no completed WAV segments to merge.");
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 44) throw new Error("The merged WAV size limit is invalid.");
  if (pauseAfterMs.length !== 0 && pauseAfterMs.length !== segments.length) {
    throw new Error("Pause timing must provide one value per WAV segment.");
  }
  if (pauseAfterMs.some((duration) => !Number.isInteger(duration) || duration < 0 || duration > 1_000)) {
    throw new Error("WAV segment pauses must be whole milliseconds between 0 and 1,000.");
  }
  const parsed: ParsedWav[] = [];
  for (const segment of segments) parsed.push(await parsePcmWav(segment));

  const reference = parsed[0].format;
  for (const item of parsed.slice(1)) {
    const format = item.format;
    if (format.channels !== reference.channels || format.sampleRate !== reference.sampleRate
      || format.byteRate !== reference.byteRate || format.blockAlign !== reference.blockAlign
      || format.bitsPerSample !== reference.bitsPerSample) {
      throw new Error("WAV segments use different PCM formats and cannot be safely merged.");
    }
  }

  const parts: BlobPart[] = [];
  let dataBytes = 0;
  parsed.forEach((item, index) => {
    parts.push(item.data.buffer.slice(item.data.byteOffset, item.data.byteOffset + item.data.byteLength) as ArrayBuffer);
    dataBytes += item.data.byteLength;

    if (index < parsed.length - 1) {
      const pauseMs = pauseAfterMs[index] ?? 0;
      const pauseFrames = Math.round(reference.sampleRate * pauseMs / 1_000);
      const pauseBytes = pauseFrames * reference.blockAlign;
      if (pauseBytes > 0) {
        parts.push(new Uint8Array(pauseBytes));
        dataBytes += pauseBytes;
      }
    }
  });
  if (dataBytes + 44 > maxBytes) {
    throw new Error("The merged WAV exceeds the 24 MB browser audio limit. Download the completed segments separately.");
  }
  if (dataBytes % reference.blockAlign !== 0) throw new Error("The merged WAV contains an incomplete PCM sample frame.");
  return new Blob([createWavHeader(reference, dataBytes), ...parts], { type: "audio/wav" });
}
